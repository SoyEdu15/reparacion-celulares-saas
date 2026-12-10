import { requireDueno } from '@/lib/auth/guards';
import { rangoPeriodo } from '@/lib/fechas-bogota';
import {
  CATEGORIA_GASTO_LABELS,
  formatoCOP,
  margenPct,
  METODO_PAGO_LABELS,
  TIPO_VENTA_LABELS,
} from '@/lib/cuentas-labels';
import { resumenCuentas } from '@/server/services/cuentas';
import { resumenInventario } from '@/server/services/inventario';
import { listarVentas } from '@/server/services/ventas';
import { PeriodoFiltro } from '@/components/tenant/periodo-filtro';

const TIPO_MOV_LABELS: Record<string, string> = {
  VENTA: 'Venta',
  PAGO_REPARACION: 'Pago reparación',
  GASTO: 'Gasto',
  COSTO_REPARACION: 'Costo reparación',
  COMPRA: 'Compra mercancía',
};

const MOVIMIENTOS_POR_PAGINA = 50;

function fechaHora(f: Date): string {
  return new Date(f).toLocaleString('es-CO', { timeZone: 'America/Bogota', dateStyle: 'short', timeStyle: 'short' });
}

function fechaLarga(dia: string): string {
  return new Date(`${dia}T12:00:00Z`).toLocaleDateString('es-CO', {
    timeZone: 'UTC',
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

export default async function CuentasPage({
  searchParams,
}: {
  searchParams: Promise<{ periodo?: string; desde?: string; hasta?: string; mov?: string; pag?: string }>;
}) {
  const session = await requireDueno();
  const sp = await searchParams;
  const rango = rangoPeriodo(sp.periodo, sp.desde, sp.hasta);
  const tenantId = session.user.tenantId;

  const [r, inventario, ventas] = await Promise.all([
    resumenCuentas(tenantId, rango.desde, rango.hasta),
    resumenInventario(tenantId),
    listarVentas(tenantId, rango.desde, rango.hasta),
  ]);

  const movimientos = [
    ...r.movimientos,
    ...ventas
      .filter((v) => !v.anulada)
      .map((v) => ({
        fecha: v.fecha,
        tipo: 'VENTA' as const,
        descripcion: v.items.map((i) => `${i.cantidad} × ${i.descripcion}`).join(', '),
        ingreso: v.total,
        egreso: 0,
        href: undefined as string | undefined,
      })),
  ].sort((a, b) => b.fecha.getTime() - a.fecha.getTime());

  // Movimientos: filtro por tipo y paginación (en memoria; ya vienen del período).
  const tipoMov = sp.mov && sp.mov in TIPO_MOV_LABELS ? sp.mov : undefined;
  const movFiltrados = tipoMov ? movimientos.filter((m) => m.tipo === tipoMov) : movimientos;
  const paginasMov = Math.max(1, Math.ceil(movFiltrados.length / MOVIMIENTOS_POR_PAGINA));
  const paginaMov = Math.min(paginasMov, Math.max(1, Math.floor(Number(sp.pag) || 1)));
  const movPagina = movFiltrados.slice((paginaMov - 1) * MOVIMIENTOS_POR_PAGINA, paginaMov * MOVIMIENTOS_POR_PAGINA);
  const urlMov = (cambios: { mov?: string; pag?: number }) => {
    const p = new URLSearchParams({ periodo: rango.periodo });
    if (rango.periodo === 'rango') {
      p.set('desde', rango.desdeDia);
      p.set('hasta', rango.hastaDia);
    }
    if (cambios.mov) p.set('mov', cambios.mov);
    if (cambios.pag && cambios.pag > 1) p.set('pag', String(cambios.pag));
    return `/cuentas?${p.toString()}#movimientos`;
  };

  const titulo =
    rango.desdeDia === rango.hastaDia
      ? fechaLarga(rango.desdeDia)
      : `${fechaLarga(rango.desdeDia)} — ${fechaLarga(rango.hastaDia)}`;

  return (
    <>
      <div className="page-header">
        <h1>Cuentas del local</h1>
        <a className="btn btn-primary" href="/ventas">
          + Registrar venta
        </a>
      </div>

      <PeriodoFiltro base="/cuentas" periodo={rango.periodo} desdeDia={rango.desdeDia} hastaDia={rango.hastaDia} />
      <p className="periodo-titulo">{titulo}</p>

      <div className="kpi-grid">
        <div className="kpi">
          <span>Ingresos</span>
          <strong>{formatoCOP(r.ingresos)}</strong>
          <small>Ventas + reparaciones entregadas · en caja: {formatoCOP(r.caja.total)}</small>
        </div>
        <div className="kpi">
          <span>Costo de lo vendido</span>
          <strong className="texto-danger">{formatoCOP(r.costos)}</strong>
          <small>Mercancía y repuestos usados</small>
        </div>
        <div className="kpi">
          <span>Gastos del local</span>
          <strong className="texto-danger">{formatoCOP(r.totalGastos)}</strong>
          <small>Arriendo, transporte, insumos…</small>
        </div>
        <div className={`kpi ${r.utilidadNeta >= 0 ? 'kpi-ok' : 'kpi-alerta'}`}>
          <span>Ganancia real</span>
          <strong>{formatoCOP(r.utilidadNeta)}</strong>
          <small>{margenPct(r.ingresos, r.utilidadNeta)} de lo que entró</small>
        </div>
      </div>

      <div className="card">
        <h2>Por tipo de ingreso</h2>
        <div className="tabla-scroll">
          <table className="data-table tabla-tarjetas">
            <thead>
              <tr>
                <th>Tipo</th>
                <th className="num">Cant.</th>
                <th className="num">Ingresó</th>
                <th className="num">Me costó</th>
                <th className="num">Gané</th>
                <th className="num">Margen</th>
              </tr>
            </thead>
            <tbody>
              {r.categorias.map((c) => (
                <tr key={c.tipo}>
                  <td className="celda-titulo">{c.tipo === 'REPARACION' ? 'Reparaciones' : TIPO_VENTA_LABELS[c.tipo]}</td>
                  <td data-label="Cant." className="num">{c.cantidad}</td>
                  <td data-label="Ingresó" className="num">{formatoCOP(c.ingreso)}</td>
                  <td data-label="Me costó" className="num">{formatoCOP(c.costo)}</td>
                  <td data-label="Gané" className={`num ${c.ganancia < 0 ? 'texto-danger' : ''}`}>
                    <strong>{formatoCOP(c.ganancia)}</strong>
                  </td>
                  <td data-label="Margen" className="num">{margenPct(c.ingreso, c.ganancia)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td className="celda-titulo">Ganancia bruta</td>
                <td></td>
                <td data-label="Ingresó" className="num">{formatoCOP(r.ingresos)}</td>
                <td data-label="Me costó" className="num">{formatoCOP(r.costos)}</td>
                <td data-label="Gané" className="num">
                  <strong>{formatoCOP(r.gananciaBruta)}</strong>
                </td>
                <td data-label="Margen" className="num">{margenPct(r.ingresos, r.gananciaBruta)}</td>
              </tr>
              <tr>
                <td className="celda-titulo">− Gastos del local</td>
                <td></td>
                <td></td>
                <td></td>
                <td data-label="Monto" className="num texto-danger">{formatoCOP(r.totalGastos)}</td>
                <td></td>
              </tr>
              <tr className="fila-total">
                <td className="celda-titulo">Ganancia real</td>
                <td></td>
                <td></td>
                <td></td>
                <td data-label="Monto" className={`num ${r.utilidadNeta < 0 ? 'texto-danger' : 'texto-ok'}`}>
                  {formatoCOP(r.utilidadNeta)}
                </td>
                <td></td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>

      <div className="dos-columnas">
        <div className="card">
          <h2>Gastos por categoría</h2>
          {r.gastosPorCategoria.length === 0 ? (
            <p className="empty-state">Sin gastos en el período.</p>
          ) : (
            <table className="data-table">
              <tbody>
                {r.gastosPorCategoria.map((g) => (
                  <tr key={g.categoria}>
                    <td>{CATEGORIA_GASTO_LABELS[g.categoria]}</td>
                    <td className="num">{formatoCOP(g.monto)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <a href="/gastos" className="btn btn-secondary btn-sm" style={{ marginTop: 12, display: 'inline-block' }}>
            Registrar gasto
          </a>
        </div>

        <div className="card">
          <h2>Caja (plata que entró)</h2>
          {r.metodos.length === 0 ? (
            <p className="empty-state">No entró plata en el período.</p>
          ) : (
            <table className="data-table">
              <tbody>
                <tr>
                  <td>Ventas de mostrador</td>
                  <td className="num">{formatoCOP(r.caja.ventasMostrador)}</td>
                </tr>
                <tr>
                  <td>Abonos de reparaciones</td>
                  <td className="num">{formatoCOP(r.caja.abonos)}</td>
                </tr>
                <tr>
                  <td>Pagos al entregar</td>
                  <td className="num">{formatoCOP(r.caja.saldos)}</td>
                </tr>
                {r.caja.devoluciones > 0 ? (
                  <tr>
                    <td>− Devoluciones a clientes</td>
                    <td className="num texto-danger">{formatoCOP(r.caja.devoluciones)}</td>
                  </tr>
                ) : null}
                <tr className="fila-total">
                  <td>
                    <strong>Total en caja</strong>
                  </td>
                  <td className="num">
                    <strong>{formatoCOP(r.caja.total)}</strong>
                  </td>
                </tr>
                {r.metodos.map((m) => (
                  <tr key={m.metodo}>
                    <td style={{ paddingLeft: 20, color: 'var(--text-muted)' }}>
                      {METODO_PAGO_LABELS[m.metodo]} <small>({m.cantidad})</small>
                    </td>
                    <td className="num" style={{ color: 'var(--text-muted)' }}>
                      {formatoCOP(m.total)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {r.caja.abonosOrdenesAbiertas > 0 ? (
            <p style={{ color: 'var(--text-muted)', fontSize: '0.75rem', margin: '12px 0 0' }}>
              {formatoCOP(r.caja.abonosOrdenesAbiertas)} son abonos de equipos que todavía no se entregan: ya están en
              caja, pero la ganancia se cuenta el día de la entrega.
            </p>
          ) : null}
          <p style={{ color: 'var(--text-muted)', fontSize: '0.75rem', margin: '12px 0 0' }}>
            Compras de mercancía en el período: <strong>{formatoCOP(r.comprasMercancia)}</strong> (no restan de la
            ganancia: pasan a ser inventario).
          </p>
          {r.invertidoEnCurso > 0 ? (
            <p style={{ color: 'var(--text-muted)', fontSize: '0.75rem', margin: '6px 0 0' }}>
              Invertido en reparaciones que aún no se entregan: <strong>{formatoCOP(r.invertidoEnCurso)}</strong> (se
              descuenta el día que se entreguen).
            </p>
          ) : null}
          {r.costosSinCobro > 0 ? (
            <p style={{ color: 'var(--danger)', fontSize: '0.75rem', margin: '6px 0 0' }}>
              Incluye {formatoCOP(r.costosSinCobro)} perdidos en reparaciones que no se pudieron hacer o se cancelaron.
            </p>
          ) : null}
          {r.abonosRetenidos > 0 ? (
            <p style={{ color: 'var(--text-muted)', fontSize: '0.75rem', margin: '6px 0 0' }}>
              Los ingresos incluyen {formatoCOP(r.abonosRetenidos)} de abonos que se quedaron en órdenes cerradas sin
              reparar.
            </p>
          ) : null}
        </div>
      </div>

      <div className="card">
        <h2>Reparaciones entregadas</h2>
        {r.reparacionesEntregadas.length === 0 ? (
          <p className="empty-state">Ninguna reparación entregada en el período.</p>
        ) : (
          <div className="tabla-scroll">
            <table className="data-table tabla-tarjetas">
              <thead>
                <tr>
                  <th>Orden</th>
                  <th>Equipo</th>
                  <th className="num">Cobrado</th>
                  <th className="num">Costos</th>
                  <th className="num">Ganancia</th>
                </tr>
              </thead>
              <tbody>
                {r.reparacionesEntregadas.map((x) => (
                  <tr key={x.reparacionId}>
                    <td data-label="Orden">
                      <a href={`/reparaciones/${x.reparacionId}`}>#{x.numeroOrden}</a>
                    </td>
                    <td data-label="Equipo">
                      {x.equipo}
                      <br />
                      <small style={{ color: 'var(--text-muted)' }}>{x.cliente}</small>
                    </td>
                    <td data-label="Cobrado" className="num">{formatoCOP(x.ingreso)}</td>
                    <td data-label="Costos" className="num">
                      {x.costo === 0 ? (
                        <a href={`/reparaciones/${x.reparacionId}#costos`} className="texto-alerta">
                          Sin registrar
                        </a>
                      ) : (
                        formatoCOP(x.costo)
                      )}
                    </td>
                    <td data-label="Ganancia" className="num">
                      <strong>{formatoCOP(x.ganancia)}</strong>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="card" id="movimientos">
        <h2>Movimientos</h2>
        <div className="filtros-estado" style={{ marginBottom: 12 }}>
          <a href={urlMov({})} className={`btn btn-sm ${!tipoMov ? 'btn-primary' : 'btn-secondary'}`}>
            Todos
          </a>
          {Object.entries(TIPO_MOV_LABELS).map(([v, l]) => (
            <a key={v} href={urlMov({ mov: v })} className={`btn btn-sm ${tipoMov === v ? 'btn-primary' : 'btn-secondary'}`}>
              {l}
            </a>
          ))}
        </div>
        {movFiltrados.length === 0 ? (
          <p className="empty-state">
            {tipoMov ? 'No hay movimientos de este tipo en el período.' : 'No hay movimientos en el período.'}
          </p>
        ) : (
          <>
            <p className="listado-conteo">
              {movFiltrados.length} {movFiltrados.length === 1 ? 'movimiento' : 'movimientos'}
              {paginasMov > 1 ? ` · página ${paginaMov} de ${paginasMov}` : ''}
            </p>
            <div className="tabla-scroll">
              <table className="data-table tabla-tarjetas">
                <thead>
                  <tr>
                    <th>Fecha</th>
                    <th>Tipo</th>
                    <th>Detalle</th>
                    <th className="num">Entra</th>
                    <th className="num">Sale</th>
                  </tr>
                </thead>
                <tbody>
                  {movPagina.map((m, i) => (
                    <tr key={i}>
                      <td data-label="Fecha" style={{ whiteSpace: 'nowrap' }}>
                        {fechaHora(m.fecha)}
                      </td>
                      <td data-label="Tipo">{TIPO_MOV_LABELS[m.tipo]}</td>
                      <td data-label="Detalle">{m.href ? <a href={m.href}>{m.descripcion}</a> : m.descripcion}</td>
                      <td data-label="Entra" className={`num texto-ok ${m.ingreso ? '' : 'celda-vacia'}`}>
                        {m.ingreso ? formatoCOP(m.ingreso) : ''}
                      </td>
                      <td data-label="Sale" className={`num texto-danger ${m.egreso ? '' : 'celda-vacia'}`}>
                        {m.egreso ? formatoCOP(m.egreso) : ''}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {paginasMov > 1 ? (
              <nav className="paginacion" aria-label="Páginas de movimientos">
                {paginaMov > 1 ? (
                  <a className="btn btn-secondary" href={urlMov({ mov: tipoMov, pag: paginaMov - 1 })}>
                    ← Más recientes
                  </a>
                ) : (
                  <span />
                )}
                {paginaMov < paginasMov ? (
                  <a className="btn btn-secondary" href={urlMov({ mov: tipoMov, pag: paginaMov + 1 })}>
                    Más antiguos →
                  </a>
                ) : null}
              </nav>
            ) : null}
          </>
        )}
      </div>

      <div className="card">
        <h2>Inventario hoy</h2>
        <p style={{ margin: 0, fontSize: '0.875rem' }}>
          {inventario.unidades} unidades en {inventario.referencias} productos · valen{' '}
          <strong>{formatoCOP(inventario.valorCosto)}</strong> a costo y{' '}
          <strong>{formatoCOP(inventario.valorVenta)}</strong> a precio de venta.
          {inventario.bajoStock > 0 ? (
            <>
              {' '}
              <a href="/inventario" className="texto-alerta">
                {inventario.bajoStock} por reponer
              </a>
              .
            </>
          ) : null}
        </p>
      </div>
    </>
  );
}
