'use server';

import { redirect } from 'next/navigation';
import { requireSession } from '@/lib/auth/guards';
import { ingresoEquipoSchema } from '@/lib/validation/reparacion';
import { crearReparacion } from '@/server/services/reparaciones';
import { notificarCambioEstado } from '@/server/services/notificaciones';
import { FOTOS_MAXIMO, FOTOS_MINIMO } from './fotos';

/** Lo que devuelve el envío del ingreso al formulario (useActionState). Si todo sale bien, redirige al recibo. */
export type EstadoIngreso = { error: string | null };

function str(fd: FormData, name: string): string | null {
  const v = fd.get(name);
  return typeof v === 'string' && v.trim() !== '' ? v.trim() : null;
}

function bool(fd: FormData, name: string): boolean {
  return fd.get(name) === 'on' || fd.get(name) === 'true';
}

function num(fd: FormData, name: string): number | null {
  const v = str(fd, name);
  if (v === null) return null;
  // Un signo menos se conserva (para que la validación lo rechace) en vez de
  // borrarse y volver positivo el monto; los puntos de miles se quitan.
  const negativo = v.trim().startsWith('-');
  const n = Number(v.replace(/[^\d]/g, ''));
  if (!Number.isFinite(n) || v.replace(/[^\d]/g, '') === '') return Number.NaN;
  return negativo ? -n : n;
}

/**
 * Revisa los primeros bytes de cada foto ANTES de crear la orden: si una no
 * es una imagen válida, la subida fallaría después de guardar la orden y
 * quedaría una orden sin fotos (y un reintento la duplicaría).
 */
async function validarFotos(fotos: File[]): Promise<string | null> {
  if (fotos.length < FOTOS_MINIMO) return `Debes adjuntar mínimo ${FOTOS_MINIMO} fotos del equipo (llevas ${fotos.length})`;
  if (fotos.length > FOTOS_MAXIMO) return `Máximo ${FOTOS_MAXIMO} fotos por ingreso`;
  for (const [i, foto] of fotos.entries()) {
    const b = new Uint8Array(await foto.slice(0, 12).arrayBuffer());
    const esJpeg = b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
    const esPng = b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47;
    const texto = (desde: number, hasta: number) => String.fromCharCode(...b.slice(desde, hasta));
    const esWebp = texto(0, 4) === 'RIFF' && texto(8, 12) === 'WEBP';
    const real = esJpeg ? 'image/jpeg' : esPng ? 'image/png' : esWebp ? 'image/webp' : null;
    if (!real || real !== foto.type) return `La foto ${i + 1} no es una imagen JPG, PNG o WebP válida`;
  }
  return null;
}

export async function crearReparacionAction(_prev: EstadoIngreso, formData: FormData): Promise<EstadoIngreso> {
  const session = await requireSession();

  const parsed = ingresoEquipoSchema.safeParse({
    clienteId: str(formData, 'clienteId'),
    clienteNombre: str(formData, 'clienteNombre'),
    clienteTelefono: str(formData, 'clienteTelefono'),
    clienteCedula: str(formData, 'clienteCedula'),
    clienteEmail: str(formData, 'clienteEmail'),

    equipoId: str(formData, 'equipoId'),
    equipoMarca: str(formData, 'equipoMarca'),
    equipoModelo: str(formData, 'equipoModelo'),
    equipoColor: str(formData, 'equipoColor'),
    equipoImei: str(formData, 'equipoImei'),

    danosReportados: str(formData, 'danosReportados') ?? '',
    estadoFisico: str(formData, 'estadoFisico'),

    tecnicoAsignadoId: str(formData, 'tecnicoAsignadoId'),

    fechaEstimadaEntrega: str(formData, 'fechaEstimadaEntrega'),
    presupuestoEstimado: num(formData, 'presupuestoEstimado'),
    presupuestoEstimadoAceptado: bool(formData, 'presupuestoEstimadoAceptado'),
    anticipo: num(formData, 'anticipo'),
    anticipoMetodoPago: str(formData, 'anticipoMetodoPago') ?? undefined,

    esGarantiaDeId: str(formData, 'esGarantiaDeId'),

    consentimientoDatos: bool(formData, 'consentimientoDatos'),

    pinTipo: str(formData, 'pinTipo'),
    pinValor: str(formData, 'pinValor'),
    consentimientoPin: bool(formData, 'consentimientoPin'),
  });

  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? 'Datos inválidos' };
  }

  const fotos = formData.getAll('fotos').filter((f): f is File => f instanceof File && f.size > 0);
  const errorFotos = await validarFotos(fotos);
  if (errorFotos) return { error: errorFotos };

  let reparacionId: string;
  try {
    const reparacion = await crearReparacion(session.user.tenantId, session.user.id, parsed.data, fotos);
    reparacionId = reparacion.id;
  } catch (e) {
    // Los errores de negocio del servicio (técnico inválido, equipo de otro
    // cliente, garantía vencida…) se muestran en el formulario sin perder lo escrito.
    console.error('No se pudo registrar el ingreso', e);
    const mensaje = e instanceof Error && e.message && !/prisma|database|connect/i.test(e.message) ? e.message : null;
    return { error: mensaje ?? 'No se pudo registrar el ingreso. Intenta de nuevo.' };
  }

  try {
    await notificarCambioEstado(session.user.tenantId, reparacionId);
  } catch (e) {
    console.error('No se pudo encolar la notificación de ingreso', e);
  }
  redirect(`/reparaciones/${reparacionId}/recibo`);
}
