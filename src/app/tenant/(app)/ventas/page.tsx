import { requireSession } from '@/lib/auth/guards';
import { hoyBogota, rangoPeriodo } from '@/lib/fechas-bogota';
import type { MetodoPago } from '@prisma/client';
import { formatoCOP, METODO_PAGO_LABELS, TIPO_VENTA_LABELS } from '@/lib/cuentas-labels';
import { listarProductos } from '@/server/services/inventario';
import { listarVentas } from '@/server/services/ventas';
import { VentaForm } from '@/components/tenant/venta-form';
import { PeriodoFiltro } from '@/components/tenant/periodo-filtro';
import { anularVentaAction, registrarVentaAction } from './actions';

function fechaHora(fecha: Date) {
  const f = new Date(fecha);
  return (
    <>
      {f.toLocaleDateString('es-CO', { timeZone: 'America/Bogota', day: '2-digit', month: '2-digit' })}
      <br />
      <small style={{ color: 'var(--text-muted)' }}>
        {f.toLocaleTimeString('es-CO', { timeZone: 'America/Bogota', timeStyle: 'short' })}
      </small>
    </>
  );
}

export default async function VentasPage({
  searchParams,
}: {
  searchParams: Promise<{
    error?: string;
    ok?: string;
    periodo?: string;
    desde?: string;
    hasta?: string;
    q?: string;
    metodo?: string;
  }>;
}) {
  const session = await requireSession();
  const esDueno = session.user.rol === 'DUENO';
  const sp = await searchParams;
  const rango = rangoPeriodo(sp.periodo, sp.desde, sp.hasta);
  const q = (sp.q ?? '').slice(0, 100);
  const metodo = sp.metodo && sp.metodo in METODO_PAGO_LABELS ? (sp.metodo as MetodoPago) : undefined;

  const [productos, ventas] = await Promise.all([
    listarProductos(session.user.tenantId),
    listarVentas(session.user.tenantId, rango.desde, rango.hasta, { q, metodoPago: metodo }),
  ]);

  const activas = ventas.filter((v) => !v.anulada);
  const totalPeriodo = activas.reduce((s, v) => s + v.total, 0);
  const costoPeriodo = activas.reduce((s, v) => s + v.costoTotal, 0);
  // URL del listado con el período y los filtros actuales (para "Limpiar" y para volver tras anular).
  const urlVentas = (filtros: { q?: string; metodo?: string }) => {
    const p = new URLSearchParams({ periodo: rango.periodo });
    if (rango.periodo === 'rango') {
      p.set('desde', rango.desdeDia);
      p.set('hasta', rango.hastaDia);
    }
    if (filtros.q) p.set('q', filtros.q);
    if (filtros.metodo) p.set('metodo', filtros.metodo);
    return `/ventas?${p.toString()}`;
  };
  const volver = urlVentas({ q, metodo });
  const filtrando = Boolean(q || metodo);

  return (
    <>
      <div className="page-header">
        <h1>Ventas</h1>
        {esDueno ? (
          <a className="btn btn-secondary" href="/cuentas">
            Ver cuentas del local →
          </a>
        ) : null}
      </div>

      {sp.error ? <p className="form-error">{sp.error}</p> : null}
      {sp.ok ? <p className="form-success">Venta registrada.</p> : null}

      <div className="card">
        <h2>Nueva venta</h2>
        {productos.length === 0 ? (
          <p style={{ color: 'var(--text-muted)', fontSize: '0.8125rem', marginTop: 0 }}>
            Todavía no hay productos en el inventario. Puedes registrar ítems libres, o{' '}
            {esDueno ? <a href="/inventario">cargar productos al inventario</a> : 'pedirle al dueño que cargue el inventario'}.
          </p>
        ) : null}
        <VentaForm
          key={sp.ok ?? 'nueva'}
          action={registrarVentaAction}
          hoy={hoyBogota()}
          productos={productos.map((p) => ({
            id: p.id,
            nombre: p.nombre,
            categoria: p.categoria,
            precioVenta: p.precioVenta,
            stock: p.stock,
            codigo: p.codigo,
          }))}
        />
      </div>

      <div className="card">
        <div className="card-header-row">
          <h2 style={{ margin: 0 }}>Ventas registradas</h2>
          <div className="totales-inline">
            <span>
              Vendido: <strong>{formatoCOP(totalPeriodo)}</strong>
            </span>
            {esDueno ? (
              <span>
                Ganancia: <strong className="texto-ok">{formatoCOP(totalPeriodo - costoPeriodo)}</strong>
              </span>
            ) : null}
          </div>
        </div>
        <PeriodoFiltro base="/ventas" periodo={rango.periodo} desdeDia={rango.desdeDia} hastaDia={rango.hastaDia} />

        <form className="buscador-listado" action="/ventas">
          <input type="hidden" name="periodo" value={rango.periodo} />
          {rango.periodo === 'rango' ? (
            <>
              <input type="hidden" name="desde" value={rango.desdeDia} />
              <input type="hidden" name="hasta" value={rango.hastaDia} />
            </>
          ) : null}
          <input
            type="search"
            name="q"
            defaultValue={q}
            aria-label="Buscar ventas"
            placeholder="Buscar por producto, cliente o nota"
          />
          <select name="metodo" defaultValue={metodo ?? ''} aria-label="Método de pago">
            <option value="">Todos los pagos</option>
            {Object.entries(METODO_PAGO_LABELS).map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
          <button type="submit" className="btn btn-primary">
            Buscar
          </button>
          {filtrando ? (
            <a className="btn btn-secondary" href={urlVentas({})}>
              Limpiar
            </a>
          ) : null}
        </form>

        {ventas.length === 0 ? (
          <p className="empty-state">
            {filtrando ? 'No hay ventas con esa búsqueda en este período.' : 'No hay ventas en este período.'}
          </p>
        ) : (
          <>
          {filtrando ? (
            <p className="listado-conteo">
              {ventas.length} {ventas.length === 1 ? 'venta' : 'ventas'} con esa búsqueda
            </p>
          ) : null}
          <div className="tabla-scroll">
            <table className="data-table tabla-tarjetas">
              <thead>
                <tr>
                  <th>Fecha</th>
                  <th>Detalle</th>
                  <th>Pago</th>
                  <th className="num">Total</th>
                  {esDueno ? <th className="num">Ganancia</th> : null}
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {ventas.map((v) => (
                  <tr key={v.id} className={v.anulada ? 'fila-anulada' : ''}>
                    <td data-label="Fecha" style={{ whiteSpace: 'nowrap' }}>{fechaHora(v.fecha)}</td>
                    <td data-label="Detalle">
                      {v.items.map((i) => (
                        <div key={i.id}>
                          {i.cantidad} × {i.descripcion}{' '}
                          <span className="badge badge-inactivo">{TIPO_VENTA_LABELS[i.tipo]}</span>
                        </div>
                      ))}
                      <small style={{ color: 'var(--text-muted)' }}>
                        {v.cliente ? `${v.cliente} · ` : ''}
                        {v.registradoPor.nombre}
                        {v.nota ? ` · ${v.nota}` : ''}
                        {v.anulada ? ' · ANULADA' : ''}
                      </small>
                    </td>
                    <td data-label="Pago">{METODO_PAGO_LABELS[v.metodoPago]}</td>
                    <td data-label="Total" className="num">{formatoCOP(v.total)}</td>
                    {esDueno ? (
                      <td data-label="Ganancia" className="num">
                        {formatoCOP(v.total - v.costoTotal)}
                      </td>
                    ) : null}
                    <td className="celda-acciones">
                      {esDueno && !v.anulada ? (
                        <form action={anularVentaAction} data-confirmar={`¿Anular esta venta de ${formatoCOP(v.total)}? Los productos vuelven al inventario.`}>
                          <input type="hidden" name="id" value={v.id} />
                          <input type="hidden" name="volver" value={volver} />
                          <button type="submit" className="btn btn-danger btn-sm">
                            Anular
                          </button>
                        </form>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          </>
        )}
        {esDueno ? (
          <p style={{ margin: '12px 0 0', fontSize: '0.8125rem' }}>
            <a href={`/cuentas?periodo=${rango.periodo}${rango.periodo === 'rango' ? `&desde=${rango.desdeDia}&hasta=${rango.hastaDia}` : ''}`}>
              Ver pagos de reparaciones y caja en Cuentas →
            </a>
          </p>
        ) : null}
      </div>
    </>
  );
}
