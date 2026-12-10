import { withTenant } from '@/lib/rls';
import { ESTADOS_ORDEN } from '@/lib/estados-reparacion';

export type GarantiaPorVencer = {
  id: string;
  numeroOrden: number;
  clienteNombre: string;
  equipo: string;
  fechaFinGarantia: Date;
};

export type Metricas = {
  porEstado: { estado: string; cantidad: number }[];
  tiempoPromedioDias: number | null;
  ingresosMes: number;
  facturasMesCount: number;
  listosParaEntregar: number;
  esperandoAprobacion: number;
  abandonadas: number;
  garantiasPorVencer: GarantiaPorVencer[];
};

const DIAS_ALERTA_GARANTIA = 7;
/** El tiempo promedio mira solo lo reciente: así refleja cómo trabaja hoy el taller y no recorre todo el historial. */
const DIAS_TIEMPO_PROMEDIO = 90;

/** Dashboard del dueño (sección 9, Fase 4): ingresos, tiempo promedio y alertas de garantía por vencer. */
export async function obtenerMetricas(tenantId: string): Promise<Metricas> {
  const ahora = new Date();
  const inicioMes = new Date(ahora.getFullYear(), ahora.getMonth(), 1);
  const limiteAlertaGarantia = new Date(ahora.getTime() + DIAS_ALERTA_GARANTIA * 24 * 60 * 60 * 1000);
  const desdeTiempoPromedio = new Date(ahora.getTime() - DIAS_TIEMPO_PROMEDIO * 24 * 60 * 60 * 1000);

  return withTenant(tenantId, async (tx) => {
    const [grupoPorEstado, entregadas, facturasMes, abandonadas, garantiasPorVencerRaw] =
      await Promise.all([
        tx.reparacion.groupBy({ by: ['estado'], _count: { _all: true } }),
        tx.reparacion.findMany({
          where: { estado: 'ENTREGADO', fechaEntregaReal: { gte: desdeTiempoPromedio } },
          select: { fechaRecibido: true, fechaEntregaReal: true },
        }),
        tx.factura.aggregate({
          _sum: { total: true },
          _count: { _all: true },
          where: { createdAt: { gte: inicioMes } },
        }),
        tx.reparacion.count({ where: { marcadoAbandonado: true } }),
        tx.reparacion.findMany({
          where: { fechaFinGarantia: { gte: ahora, lte: limiteAlertaGarantia } },
          orderBy: { fechaFinGarantia: 'asc' },
          select: {
            id: true,
            numeroOrden: true,
            fechaFinGarantia: true,
            cliente: { select: { nombre: true } },
            equipo: { select: { marca: true, modelo: true } },
          },
        }),
      ]);

    const garantiasPorVencer: GarantiaPorVencer[] = garantiasPorVencerRaw.map((r) => ({
      id: r.id,
      numeroOrden: r.numeroOrden,
      clienteNombre: r.cliente.nombre,
      equipo: `${r.equipo.marca} ${r.equipo.modelo}`,
      fechaFinGarantia: r.fechaFinGarantia!,
    }));

    const tiempoPromedioDias =
      entregadas.length > 0
        ? entregadas.reduce((acc, r) => acc + (r.fechaEntregaReal!.getTime() - r.fechaRecibido.getTime()), 0) /
          entregadas.length /
          (1000 * 60 * 60 * 24)
        : null;

    const conteoPorEstado = new Map(grupoPorEstado.map((g) => [g.estado, g._count._all]));
    const porEstado = ESTADOS_ORDEN.map((estado) => ({ estado, cantidad: conteoPorEstado.get(estado) ?? 0 }));

    return {
      porEstado,
      tiempoPromedioDias,
      ingresosMes: facturasMes._sum.total ?? 0,
      facturasMesCount: facturasMes._count._all,
      listosParaEntregar: conteoPorEstado.get('LISTO_PARA_ENTREGA') ?? 0,
      esperandoAprobacion: conteoPorEstado.get('ESPERANDO_APROBACION_CLIENTE') ?? 0,
      abandonadas,
      garantiasPorVencer,
    };
  });
}
