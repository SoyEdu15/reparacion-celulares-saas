import { S3Client, PutObjectCommand, GetObjectCommand } from '@aws-sdk/client-s3';
import { randomUUID } from 'node:crypto';

// MinIO en local, Cloudflare R2 en producción — misma interfaz S3, solo
// cambian las variables de entorno (STORAGE_ENDPOINT/credenciales).
const client = new S3Client({
  region: process.env.STORAGE_REGION ?? 'auto',
  endpoint: process.env.STORAGE_ENDPOINT,
  forcePathStyle: process.env.STORAGE_FORCE_PATH_STYLE === 'true',
  credentials: {
    accessKeyId: process.env.STORAGE_ACCESS_KEY_ID as string,
    secretAccessKey: process.env.STORAGE_SECRET_ACCESS_KEY as string,
  },
});

const BUCKET_FOTOS = process.env.STORAGE_BUCKET_FOTOS as string;
const BUCKET_COMPROBANTES = process.env.STORAGE_BUCKET_COMPROBANTES as string;

const CONTENT_TYPES_PERMITIDOS = new Set(['image/jpeg', 'image/png', 'image/webp']);
const EXTENSION_POR_TIPO: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

const TAMANO_MAXIMO = 10 * 1024 * 1024; // 10 MB, igual que el límite de las Server Actions

/**
 * El tipo que declara el navegador (file.type) lo controla quien sube el
 * archivo. Aquí se revisan los primeros bytes reales: si no es de verdad un
 * JPEG, PNG o WebP (por ejemplo, una página HTML disfrazada), se rechaza.
 */
function verificarImagen(buffer: Buffer, tipoDeclarado: string): void {
  if (buffer.length === 0 || buffer.length > TAMANO_MAXIMO) {
    throw new Error('La imagen está vacía o pesa más de 10 MB.');
  }
  const esJpeg = buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  const esPng = buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  const esWebp = buffer.subarray(0, 4).toString('latin1') === 'RIFF' && buffer.subarray(8, 12).toString('latin1') === 'WEBP';
  const real = esJpeg ? 'image/jpeg' : esPng ? 'image/png' : esWebp ? 'image/webp' : null;
  if (!real || real !== tipoDeclarado) {
    throw new Error('El archivo no es una imagen JPG, PNG o WebP válida.');
  }
}

export function buildFotoKey(tenantId: string, reparacionId: string, contentType: string): string {
  const ext = EXTENSION_POR_TIPO[contentType] ?? 'bin';
  return `${tenantId}/${reparacionId}/${randomUUID()}.${ext}`;
}

/**
 * URL para ver una foto en la app. Pasa por /media/foto (ver
 * app/tenant/media/[tipo]/route.ts), que revisa la sesión y descarga del
 * almacenamiento: el bucket nunca queda expuesto y funciona desde cualquier
 * dominio, también por un túnel hacia un servidor local.
 */
export async function presignFotoView(key: string): Promise<string> {
  return `/media/foto?k=${encodeURIComponent(key)}`;
}

/**
 * Sube el archivo desde el servidor (Server Action recibe el File
 * directamente en el FormData). Más simple que URLs firmadas de subida
 * para el MVP; el bucket sigue siendo privado y la lectura sigue yendo
 * por presignFotoView. Migrar a subida directa navegador→R2 es un cambio
 * aislado a este archivo si hace falta más adelante por volumen.
 */
export async function uploadFoto(tenantId: string, reparacionId: string, file: File): Promise<string> {
  if (!CONTENT_TYPES_PERMITIDOS.has(file.type)) {
    throw new Error(`Tipo de archivo no permitido: ${file.type}`);
  }
  const buffer = Buffer.from(await file.arrayBuffer());
  verificarImagen(buffer, file.type);
  const key = buildFotoKey(tenantId, reparacionId, file.type);
  await client.send(new PutObjectCommand({ Bucket: BUCKET_FOTOS, Key: key, Body: buffer, ContentType: file.type }));
  await subirVariantesFoto(key, buffer);
  return key;
}

/**
 * Versiones livianas de cada foto: una miniatura (~400 px) para las listas
 * y una mediana (~1600 px) para verla en grande. Se guardan junto al
 * original con un sufijo fijo (ver claveVarianteFoto). Si sharp no está o
 * la conversión falla, la foto queda solo con el original y la ruta
 * /media/foto lo sirve en su lugar: nunca se pierde la subida por esto.
 */
const VARIANTES_FOTO = { thumb: 400, med: 1600 } as const;
export type VarianteFoto = keyof typeof VARIANTES_FOTO;

export function claveVarianteFoto(key: string, variante: VarianteFoto): string {
  return `${key}.${variante}.webp`;
}

async function subirVariantesFoto(key: string, original: Buffer): Promise<void> {
  try {
    const { default: sharp } = await import('sharp');
    await Promise.all(
      (Object.entries(VARIANTES_FOTO) as [VarianteFoto, number][]).map(async ([variante, lado]) => {
        const webp = await sharp(original)
          .rotate() // respeta la orientación EXIF de las fotos del celular
          .resize(lado, lado, { fit: 'inside', withoutEnlargement: true })
          .webp({ quality: variante === 'thumb' ? 70 : 80 })
          .toBuffer();
        await client.send(
          new PutObjectCommand({ Bucket: BUCKET_FOTOS, Key: claveVarianteFoto(key, variante), Body: webp, ContentType: 'image/webp' }),
        );
      }),
    );
  } catch (err) {
    console.error('[fotos] no se pudieron generar las versiones livianas', key, err);
  }
}

/**
 * Logo del negocio (sección 5): vive en el bucket de "comprobantes" (activo
 * de marca del tenant, no una foto de equipo de un cliente). El bucket
 * sigue siendo privado — la pantalla de login (Paso 2) genera una URL
 * firmada al vuelo en cada render, igual que las fotos de equipo.
 */
export async function uploadLogo(tenantId: string, file: File): Promise<string> {
  if (!CONTENT_TYPES_PERMITIDOS.has(file.type)) {
    throw new Error(`Tipo de archivo no permitido: ${file.type}`);
  }
  const ext = EXTENSION_POR_TIPO[file.type] ?? 'bin';
  const key = `logos/${tenantId}/${randomUUID()}.${ext}`;
  const buffer = Buffer.from(await file.arrayBuffer());
  verificarImagen(buffer, file.type);
  await client.send(new PutObjectCommand({ Bucket: BUCKET_COMPROBANTES, Key: key, Body: buffer, ContentType: file.type }));
  return key;
}

/** URL para ver el logo del taller en la app (ver presignFotoView). */
export async function presignLogoView(key: string): Promise<string> {
  return `/media/logo?k=${encodeURIComponent(key)}`;
}

/**
 * Descarga el logo como buffer para adjuntarlo embebido (Content-ID) en un
 * correo — a diferencia de la vista en pantalla, una URL firmada de 5
 * minutos no sirve ahí porque el cliente puede abrir el correo horas o
 * días después. Server-to-server, no necesita presign.
 */
async function descargarObjeto(bucket: string, key: string): Promise<{ buffer: Buffer; contentType: string } | null> {
  try {
    const respuesta = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
    if (!respuesta.Body) return null;
    const bytes = await respuesta.Body.transformToByteArray();
    return { buffer: Buffer.from(bytes), contentType: respuesta.ContentType ?? 'image/png' };
  } catch {
    return null;
  }
}

export function descargarLogo(key: string): Promise<{ buffer: Buffer; contentType: string } | null> {
  return descargarObjeto(BUCKET_COMPROBANTES, key);
}

/**
 * Descarga una foto de equipo como buffer para adjuntarla embebida en un
 * correo (mismo motivo que descargarLogo: una URL firmada expira en
 * minutos y el correo se puede abrir días después).
 */
export function descargarFoto(key: string): Promise<{ buffer: Buffer; contentType: string } | null> {
  return descargarObjeto(BUCKET_FOTOS, key);
}
