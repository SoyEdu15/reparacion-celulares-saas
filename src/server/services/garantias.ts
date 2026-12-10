import type { Prisma } from '@prisma/client';
import { withTenant } from '@/lib/rls';

type Tx = Prisma.TransactionClient;

export class ErrorGarantia extends Error {}

/** Garantía vigente de una orden entregada (para avisar en el ingreso). */
export type GarantiaVigente = {
  reparacionId: string;
  numeroOrden: number;
  fechaFinGarantia: string; // ISO
  trabajo: string;
  equipoId: string;
  equipo: string;
  clienteId: string;
};

const SELECT = {
  id: true,
  numeroOrden: true,
  fechaFinGarantia: true,
  diagnosticoTexto: true,
  danosReportados: true,
  equipoId: true,
  clienteId: true,
  tipoReparacion: { select: { nombre: true } },
  equipo: { select: { marca: true, modelo: true } },
} satisfies Prisma.ReparacionSelect;

type Fila = Prisma.ReparacionGetPayload<{ select: typeof SELECT }>;

function recortar(texto: string, max = 80): string {
  const t = texto.replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

function aGarantia(r: Fila): GarantiaVigente {
  return {
    reparacionId: r.id,
    numeroOrden: r.numeroOrden,
    fechaFinGarantia: r.fechaFinGarantia!.toISOString(),
    trabajo: recortar(r.tipoReparacion?.nombre ?? r.diagnosticoTexto ?? r.danosReportados),
    equipoId: r.equipoId,
    equipo: `${r.equipo.marca} ${r.equipo.modelo}`,
    clienteId: r.clienteId,
  };
}

function whereVigentes(filtro: Prisma.ReparacionWhereInput): Prisma.ReparacionWhereInput {
  return { ...filtro, estado: 'ENTREGADO', fechaFinGarantia: { gt: new Date() } };
}

/** Garantías vigentes de varios equipos (los del cliente elegido en el ingreso), la que vence más tarde primero. */
export async function garantiasVigentesPorEquipos(tenantId: string, equipoIds: string[]): Promise<GarantiaVigente[]> {
  if (equipoIds.length === 0) return [];
  const filas = await withTenant(tenantId, (tx) =>
    tx.reparacion.findMany({
      where: whereVigentes({ equipoId: { in: equipoIds } }),
      orderBy: { fechaFinGarantia: 'desc' },
      select: SELECT,
    }),
  );
  return filas.map(aGarantia);
}

/** Garantías vigentes de cualquier equipo del taller con ese IMEI/serial exacto. */
export async function garantiasVigentesPorImei(tenantId: string, imei: string): Promise<GarantiaVigente[]> {
  const limpio = imei.trim();
  if (limpio.length < 5) return [];
  const filas = await withTenant(tenantId, (tx) =>
    tx.reparacion.findMany({
      where: whereVigentes({ equipo: { imei: { equals: limpio, mode: 'insensitive' } } }),
      orderBy: { fechaFinGarantia: 'desc' },
      take: 5,
      select: SELECT,
    }),
  );
  return filas.map(aGarantia);
}

/**
 * Valida, dentro de la transacción del ingreso, que la orden original de un
 * reclamo de garantía exista, esté entregada, con garantía vigente, y sea del
 * mismo equipo (el elegido, o uno con el mismo IMEI que se escribió).
 */
export async function validarOrdenGarantia(
  tx: Tx,
  reparacionId: string,
  equipo: { equipoId: string | null; imei: string | null },
) {
  const original = await tx.reparacion.findUnique({
    where: { id: reparacionId },
    select: {
      id: true,
      numeroOrden: true,
      estado: true,
      fechaFinGarantia: true,
      equipoId: true,
      equipo: { select: { imei: true, clienteId: true } },
    },
  });
  if (!original || original.estado !== 'ENTREGADO' || !original.fechaFinGarantia || original.fechaFinGarantia <= new Date()) {
    throw new ErrorGarantia('La orden de garantía elegida ya no tiene garantía vigente');
  }
  const mismoEquipo =
    (equipo.equipoId != null && equipo.equipoId === original.equipoId) ||
    (equipo.equipoId == null &&
      !!equipo.imei &&
      !!original.equipo.imei &&
      equipo.imei.trim().toLowerCase() === original.equipo.imei.trim().toLowerCase());
  if (!mismoEquipo) {
    throw new ErrorGarantia(`La garantía de la orden #${original.numeroOrden} es de otro equipo`);
  }
  return original;
}
