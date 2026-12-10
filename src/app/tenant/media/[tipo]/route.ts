import { NextResponse, type NextRequest } from 'next/server';
import { auth } from '@/lib/auth/tenant-auth';
import { getCurrentTenant } from '@/lib/tenant-context';
import { claveVarianteFoto, descargarFoto, descargarLogo } from '@/lib/storage/r2';

/**
 * Sirve fotos de equipos y logos a través de la propia app, en vez de mandar
 * al navegador una URL firmada del almacenamiento. Así funciona desde
 * cualquier dominio (también por un túnel hacia un servidor local, donde el
 * almacenamiento no es accesible desde afuera) y el permiso se revisa aquí:
 *  - logo: público, pero solo el logo vigente del taller de este dominio;
 *  - foto: solo con sesión iniciada en ese mismo taller. Con ?t=thumb o
 *    ?t=med se sirve la versión liviana (WebP); las fotos viejas no la
 *    tienen y caen al original.
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ tipo: string }> }) {
  const { tipo } = await params;
  const key = req.nextUrl.searchParams.get('k') ?? '';
  const tenant = await getCurrentTenant();
  if (!tenant || !key || key.includes('..') || !/^[A-Za-z0-9/_.-]+$/.test(key) || key.length > 300) {
    return new NextResponse(null, { status: 404 });
  }

  let archivo: { buffer: Buffer; contentType: string } | null = null;
  if (tipo === 'logo') {
    if (key !== tenant.logoUrl) return new NextResponse(null, { status: 404 });
    archivo = await descargarLogo(key);
  } else if (tipo === 'foto') {
    const session = await auth();
    if (!session?.user || session.user.tenantId !== tenant.id || !key.startsWith(`${tenant.id}/`)) {
      return new NextResponse(null, { status: 403 });
    }
    const variante = req.nextUrl.searchParams.get('t');
    if (variante === 'thumb' || variante === 'med') {
      archivo = await descargarFoto(claveVarianteFoto(key, variante));
    }
    archivo ??= await descargarFoto(key);
  }
  if (!archivo) return new NextResponse(null, { status: 404 });

  return new NextResponse(new Uint8Array(archivo.buffer), {
    headers: {
      // Solo se sirven imágenes; cualquier otra cosa se descarga, nunca se ejecuta.
      'Content-Type': ['image/jpeg', 'image/png', 'image/webp'].includes(archivo.contentType)
        ? archivo.contentType
        : 'application/octet-stream',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
      // Cada foto tiene una clave única que nunca cambia: el navegador puede
      // reutilizarla sin volver a pedirla. Solo en su caché privada.
      'Cache-Control': tipo === 'logo' ? 'public, max-age=3600' : 'private, max-age=86400, immutable',
    },
  });
}
