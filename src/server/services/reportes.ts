import { withTenant } from '@/lib/rls';
import { ESTADO_LABELS } from '@/lib/estados-reparacion';
import { diaBogota, esDiaValido, hoyBogota, inicioDiaBogota, sumarDias } from '@/lib/fechas-bogota';
import type { FilaCsv } from '@/lib/reportes/csv';

/** Filas que se leen de la base de datos por cada lote del CSV. */
const TAMANO_LOTE = 500;

function fecha(d: Date | null): string {
  return d ? diaBogota(new Date(d)) : '';
}

export type RangoReporte = { desdeDia: string; hastaDia: string; desde: Date; hasta: Date };

/**
 * Rango de fechas de un reporte, en días de Bogotá e inclusivo. Si no llega
 * un rango válido se usan los últimos 12 meses: un reporte nunca recorre
 * toda la historia del taller de una sola vez.
 */
export function rangoReporte(desdeParam?: string | null, hastaParam?: string | null): RangoReporte {
  let desdeDia: string;
  let hastaDia: string;
  if (esDiaValido(desdeParam) && esDiaValido(hastaParam)) {
    [desdeDia, hastaDia] = desdeParam <= hastaParam ? [desdeParam, hastaParam] : [hastaParam, desdeParam];
  } else {
    hastaDia = hoyBogota();
    const d = new Date(`${hastaDia}T00:00:00.000Z`);
    d.setUTCFullYear(d.getUTCFullYear() - 1);
    desdeDia = sumarDias(d.toISOString().slice(0, 10), 1);
  }
  return { desdeDia, hastaDia, desde: inicioDiaBogota(desdeDia), hasta: inicioDiaBogota(sumarDias(hastaDia, 1)) };
}

export const ENCABEZADOS_REPARACIONES = [
  'Orden',
  'Fecha recibido',
  'Cliente',
  'Teléfono',
  'Equipo',
  'IMEI',
  'Estado',
  'Técnico',
  'Presupuesto final',
  'Fecha entrega',
  'Garantía hasta',
];

/** Reparaciones recibidas en el rango, por lotes (orden ascendente). */
export async function* lotesReparaciones(tenantId: string, rango: RangoReporte): AsyncGenerator<FilaCsv[]> {
  let ultimoNumero = 0;
  for (;;) {
    const lote = await withTenant(tenantId, (tx) =>
      tx.reparacion.findMany({
        where: { fechaRecibido: { gte: rango.desde, lt: rango.hasta }, numeroOrden: { gt: ultimoNumero } },
        orderBy: { numeroOrden: 'asc' },
        take: TAMANO_LOTE,
        select: {
          numeroOrden: true,
          fechaRecibido: true,
          estado: true,
          presupuestoFinal: true,
          presupuestoEstimado: true,
          fechaEntregaReal: true,
          fechaFinGarantia: true,
          cliente: { select: { nombre: true, telefono: true } },
          equipo: { select: { marca: true, modelo: true, imei: true } },
          tecnicoAsignado: { select: { nombre: true } },
        },
      }),
    );
    if (lote.length === 0) return;
    yield lote.map((r) => [
      r.numeroOrden,
      fecha(r.fechaRecibido),
      r.cliente.nombre,
      r.cliente.telefono,
      `${r.equipo.marca} ${r.equipo.modelo}`,
      r.equipo.imei,
      ESTADO_LABELS[r.estado] ?? r.estado,
      r.tecnicoAsignado?.nombre ?? '',
      r.presupuestoFinal ?? r.presupuestoEstimado,
      fecha(r.fechaEntregaReal),
      fecha(r.fechaFinGarantia),
    ]);
    if (lote.length < TAMANO_LOTE) return;
    ultimoNumero = lote[lote.length - 1]!.numeroOrden;
  }
}

export const ENCABEZADOS_CLIENTES = ['Nombre', 'Teléfono', 'Cédula', 'Email', 'Fecha registro', 'Equipos', 'Reparaciones'];

/**
 * Clientes por lotes. Sin rango salen todos (la lista de clientes es la
 * base de contactos del taller y no tendría sentido cortarla por fecha);
 * con rango, solo los registrados en esas fechas.
 */
export async function* lotesClientes(tenantId: string, rango: RangoReporte | null): AsyncGenerator<FilaCsv[]> {
  let cursor: string | null = null;
  for (;;) {
    const lote = await withTenant(tenantId, (tx) =>
      tx.cliente.findMany({
        where: rango ? { createdAt: { gte: rango.desde, lt: rango.hasta } } : {},
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        take: TAMANO_LOTE,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
        select: {
          id: true,
          nombre: true,
          telefono: true,
          cedula: true,
          email: true,
          createdAt: true,
          _count: { select: { equipos: true, reparaciones: true } },
        },
      }),
    );
    if (lote.length === 0) return;
    yield lote.map((c) => [c.nombre, c.telefono, c.cedula, c.email, fecha(c.createdAt), c._count.equipos, c._count.reparaciones]);
    if (lote.length < TAMANO_LOTE) return;
    cursor = lote[lote.length - 1]!.id;
  }
}

export const ENCABEZADOS_FACTURAS = ['Factura', 'Fecha', 'Orden', 'Cliente', 'Subtotal reparación', 'Cargo bodegaje', 'Total'];

/** Facturas emitidas en el rango, por lotes. */
export async function* lotesFacturas(tenantId: string, rango: RangoReporte): AsyncGenerator<FilaCsv[]> {
  let ultimoNumero = 0;
  for (;;) {
    const lote = await withTenant(tenantId, (tx) =>
      tx.factura.findMany({
        where: { createdAt: { gte: rango.desde, lt: rango.hasta }, numeroFactura: { gt: ultimoNumero } },
        orderBy: { numeroFactura: 'asc' },
        take: TAMANO_LOTE,
        select: {
          numeroFactura: true,
          createdAt: true,
          subtotalReparacion: true,
          cargoBodegaje: true,
          total: true,
          reparacion: { select: { numeroOrden: true, cliente: { select: { nombre: true } } } },
        },
      }),
    );
    if (lote.length === 0) return;
    yield lote.map((f) => [
      f.numeroFactura,
      fecha(f.createdAt),
      f.reparacion.numeroOrden,
      f.reparacion.cliente.nombre,
      f.subtotalReparacion,
      f.cargoBodegaje,
      f.total,
    ]);
    if (lote.length < TAMANO_LOTE) return;
    ultimoNumero = lote[lote.length - 1]!.numeroFactura;
  }
}
