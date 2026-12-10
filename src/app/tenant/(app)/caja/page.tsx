import { requireDueno } from '@/lib/auth/guards';
import { esDiaValido, hoyBogota, sumarDias } from '@/lib/fechas-bogota';
import { formatoCOP, METODO_PAGO_LABELS } from '@/lib/cuentas-labels';
import { listarCierresCaja, resumenCajaDia } from '@/server/services/caja';
import { cerrarCajaAction } from './actions';

function miles(n: number): string {
  return n.toLocaleString('es-CO');
}

function nombreDia(dia: string): string {
  return new Date(`${dia}T17:00:00Z`).toLocaleDateString('es-CO', {
    timeZone: 'America/Bogota',
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });
}

export default async function CajaPage({
  searchParams,
}: {
  searchParams: Promise<{ dia?: string; error?: string; ok?: string }>;
}) {
  const session = await requireDueno();
  const sp = await searchParams;
  const hoy = hoyBogota();
  const dia = esDiaValido(sp.dia) && sp.dia <= hoy ? sp.dia : hoy;
  const [r, cierres] = await Promise.all([
    resumenCajaDia(session.user.tenantId, dia),
    listarCierresCaja(session.user.tenantId),
  ]);
  const c = r.cierre;
  const base = c?.baseInicial ?? r.baseSugerida;
  const salidas = c?.salidasEfectivo ?? r.salidasSugeridas;
  const esperado = base + r.entradasEfectivo - salidas;

  return (
    <>
      <div className="page-header">
        <h1>Cierre de caja</h1>
        <a className="btn btn-secondary" href="/cuentas">
          Ver cuentas →
        </a>
      </div>

      {sp.error ? <p className="form-error">{sp.error}</p> : null}
      {sp.ok ? <p className="form-success">Cierre guardado.</p> : null}

      <div className="card">
        <div className="card-header-row">
          <h2 style={{ margin: 0, textTransform: 'capitalize' }}>{nombreDia(dia)}</h2>
          <div className="filtros-estado">
            <a className="btn btn-secondary" href={`/caja?dia=${sumarDias(dia, -1)}`}>
              ← Día anterior
            </a>
            {dia < hoy ? (
              <a className="btn btn-secondary" href={`/caja?dia=${sumarDias(dia, 1)}`}>
                Día siguiente →
              </a>
            ) : null}
            {dia !== hoy ? (
              <a className="btn btn-secondary" href="/caja">
                Hoy
              </a>
            ) : null}
          </div>
        </div>

        <div className="totales-inline" style={{ flexWrap: 'wrap', margin: '12px 0' }}>
          <span>
            Entró en efectivo: <strong className="texto-ok">{formatoCOP(r.entradasEfectivo)}</strong>
          </span>
          <span>
            Por otros medios: <strong>{formatoCOP(r.otrosMedios)}</strong>
          </span>
          <span>
            Salidas del día: <strong className="texto-danger">{formatoCOP(r.salidasSugeridas)}</strong>
          </span>
        </div>
        {r.porMetodo.length ? (
          <p style={{ color: 'var(--text-muted)', fontSize: '0.8125rem', marginTop: 0 }}>
            {r.porMetodo.map((m) => `${METODO_PAGO_LABELS[m.metodo]}: ${formatoCOP(m.total)}`).join(' · ')}
            {r.salidasSugeridas
              ? ` — Salidas: gastos ${formatoCOP(r.gastosDia)}, mercancía ${formatoCOP(r.comprasDia)}, costos de reparaciones ${formatoCOP(r.costosDia)}`
              : ''}
          </p>
        ) : null}

        <form action={cerrarCajaAction} className="form-grid" data-confirmar={c ? 'Ya hay un cierre para este día. ¿Reemplazarlo?' : undefined}>
          <input type="hidden" name="dia" value={dia} />
          <label className="form-field" title="Efectivo con el que se abrió el cajón (por defecto, lo contado en el último cierre).">
            Base inicial
            <div className="input-prefijo">
              <span className="input-prefijo-tag">$</span>
              <input name="baseInicial" inputMode="numeric" defaultValue={miles(base)} />
            </div>
          </label>
          <label className="form-field" title="Lo que salió del cajón en efectivo (gastos, compras, repuestos). Ajústalo si algo se pagó por transferencia.">
            Salidas en efectivo
            <div className="input-prefijo">
              <span className="input-prefijo-tag">$</span>
              <input name="salidasEfectivo" inputMode="numeric" defaultValue={miles(salidas)} />
            </div>
          </label>
          <label className="form-field">
            Efectivo contado
            <div className="input-prefijo">
              <span className="input-prefijo-tag">$</span>
              <input
                name="efectivoContado"
                inputMode="numeric"
                required
                placeholder="Cuenta el cajón"
                defaultValue={c ? miles(c.efectivoContado) : ''}
              />
            </div>
          </label>
          <label className="form-field" style={{ gridColumn: 'span 2' }}>
            Nota (opcional)
            <input name="nota" maxLength={300} defaultValue={c?.nota ?? ''} placeholder="Ej. se sacaron $50.000 para el banco" />
          </label>
          <button type="submit" className="btn btn-primary">
            {c ? 'Actualizar cierre' : 'Cerrar caja'}
          </button>
        </form>

        <p style={{ marginBottom: 0 }}>
          Debería haber en el cajón: <strong>{formatoCOP(esperado)}</strong>{' '}
          <small style={{ color: 'var(--text-muted)' }}>
            (base {formatoCOP(base)} + entradas {formatoCOP(r.entradasEfectivo)} − salidas {formatoCOP(salidas)})
          </small>
        </p>
        {c ? (
          <p className={c.diferencia === 0 ? 'texto-ok' : c.diferencia < 0 ? 'texto-danger' : ''} style={{ fontWeight: 600 }}>
            {c.diferencia === 0
              ? 'La caja cuadra.'
              : c.diferencia < 0
                ? `Falta ${formatoCOP(-c.diferencia)} en el cajón.`
                : `Sobra ${formatoCOP(c.diferencia)} en el cajón.`}{' '}
            <small style={{ color: 'var(--text-muted)', fontWeight: 400 }}>Cerró {c.cerradoPor.nombre}.</small>
          </p>
        ) : null}
      </div>

      <div className="card">
        <h2>Cierres anteriores</h2>
        {cierres.length === 0 ? (
          <p className="empty-state">Todavía no hay cierres de caja.</p>
        ) : (
          <div className="tabla-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Día</th>
                  <th className="num">Esperado</th>
                  <th className="num">Contado</th>
                  <th className="num">Diferencia</th>
                  <th>Cerró</th>
                </tr>
              </thead>
              <tbody>
                {cierres.map((x) => (
                  <tr key={x.id}>
                    <td>
                      <a href={`/caja?dia=${x.dia}`}>{x.dia.split('-').reverse().join('/')}</a>
                    </td>
                    <td className="num">{formatoCOP(x.efectivoEsperado)}</td>
                    <td className="num">{formatoCOP(x.efectivoContado)}</td>
                    <td className={`num ${x.diferencia < 0 ? 'texto-danger' : x.diferencia > 0 ? '' : 'texto-ok'}`}>
                      {x.diferencia > 0 ? '+' : ''}
                      {formatoCOP(x.diferencia)}
                    </td>
                    <td>{x.cerradoPor.nombre}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}
