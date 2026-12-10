import type { MetodoPago } from '@prisma/client';
import { withTenant } from '@/lib/rls';
import { inicioDiaBogota, sumarDias } from '@/lib/fechas-bogota';

/**
 * Lo que movió la caja un día (en Bogotá), para el cierre:
 *  - entradas en efectivo: ventas de mostrador no anuladas + abonos y saldos
 *    de reparaciones − devoluciones, todo pagado en EFECTIVO;
 *  - otros medios (transferencia, tarjeta, otro): solo referencia, no están en el cajón;
 *  - salidas sugeridas: gastos, compras de mercancía y costos de reparaciones
 *    del día (el dueño ajusta cuánto de eso salió en efectivo del cajón);
 *  - base sugerida: lo que se contó en el último cierre anterior.
 */
export async function resumenCajaDia(tenantId: string, dia: string) {
  const rango = { gte: inicioDiaBogota(dia), lt: inicioDiaBogota(sumarDias(dia, 1)) };
  const [ventas, pagos, gastos, entradas, costos, cierre, anterior] = await withTenant(tenantId, (tx) =>
    Promise.all([
      tx.venta.groupBy({ by: ['metodoPago'], where: { anulada: false, fecha: rango }, _sum: { total: true } }),
      tx.pagoReparacion.findMany({ where: { fecha: rango }, select: { tipo: true, monto: true, metodoPago: true } }),
      tx.gasto.aggregate({ where: { fecha: rango }, _sum: { monto: true } }),
      tx.entradaInventario.findMany({ where: { fecha: rango }, select: { cantidad: true, costoUnitario: true } }),
      tx.costoReparacion.aggregate({ where: { fecha: rango }, _sum: { monto: true } }),
      tx.cierreCaja.findUnique({
        where: { tenantId_dia: { tenantId, dia } },
        include: { cerradoPor: { select: { nombre: true } } },
      }),
      tx.cierreCaja.findFirst({ where: { dia: { lt: dia } }, orderBy: { dia: 'desc' } }),
    ]),
  );

  const porMetodo = new Map<MetodoPago, number>();
  const sumar = (m: MetodoPago, v: number) => porMetodo.set(m, (porMetodo.get(m) ?? 0) + v);
  for (const v of ventas) sumar(v.metodoPago, v._sum.total ?? 0);
  for (const p of pagos) sumar(p.metodoPago, p.tipo === 'DEVOLUCION' ? -p.monto : p.monto);

  const entradasEfectivo = porMetodo.get('EFECTIVO') ?? 0;
  const otrosMedios = [...porMetodo.entries()].filter(([m]) => m !== 'EFECTIVO').reduce((s, [, v]) => s + v, 0);
  const gastosDia = gastos._sum.monto ?? 0;
  const comprasDia = entradas.reduce((s, e) => s + e.cantidad * e.costoUnitario, 0);
  const costosDia = costos._sum.monto ?? 0;

  return {
    entradasEfectivo,
    otrosMedios,
    porMetodo: [...porMetodo.entries()].map(([metodo, total]) => ({ metodo, total })),
    gastosDia,
    comprasDia,
    costosDia,
    salidasSugeridas: gastosDia + comprasDia + costosDia,
    baseSugerida: anterior?.efectivoContado ?? 0,
    cierre,
  };
}

export async function guardarCierreCaja(
  tenantId: string,
  usuarioId: string,
  data: { dia: string; baseInicial: number; salidasEfectivo: number; efectivoContado: number; nota?: string },
) {
  // Las entradas se recalculan en el servidor: no se confía en lo que venga del formulario.
  const r = await resumenCajaDia(tenantId, data.dia);
  const efectivoEsperado = data.baseInicial + r.entradasEfectivo - data.salidasEfectivo;
  const valores = {
    baseInicial: data.baseInicial,
    entradasEfectivo: r.entradasEfectivo,
    salidasEfectivo: data.salidasEfectivo,
    efectivoEsperado,
    efectivoContado: data.efectivoContado,
    diferencia: data.efectivoContado - efectivoEsperado,
    otrosMedios: r.otrosMedios,
    nota: data.nota ?? null,
    cerradoPorId: usuarioId,
  };
  return withTenant(tenantId, (tx) =>
    tx.cierreCaja.upsert({
      where: { tenantId_dia: { tenantId, dia: data.dia } },
      create: { tenantId, dia: data.dia, ...valores },
      update: valores,
    }),
  );
}

export function listarCierresCaja(tenantId: string, limite = 30) {
  return withTenant(tenantId, (tx) =>
    tx.cierreCaja.findMany({
      orderBy: { dia: 'desc' },
      take: limite,
      include: { cerradoPor: { select: { nombre: true } } },
    }),
  );
}
