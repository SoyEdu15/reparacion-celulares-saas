import { requireDueno } from '@/lib/auth/guards';
import { getCurrentTenant } from '@/lib/tenant-context';
import { listarPorCobrar } from '@/server/services/por-cobrar';
import { ESTADO_LABELS, badgeClassParaEstado } from '@/lib/estados-reparacion';
import { formatoCOP } from '@/lib/cuentas-labels';
import { mensajeCobroOrden, nombreTaller } from '@/lib/whatsapp';
import { BotonWhatsApp } from '@/components/tenant/boton-whatsapp';

export default async function PorCobrarPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const session = await requireDueno();
  const sp = await searchParams;
  const q = (sp.q ?? '').slice(0, 100);
  const [ordenes, tenant] = await Promise.all([listarPorCobrar(session.user.tenantId, q), getCurrentTenant()]);
  const taller = nombreTaller(tenant);
  const total = ordenes.reduce((s, o) => s + o.saldo, 0);

  return (
    <>
      <div className="page-header">
        <h1>Por cobrar</h1>
      </div>

      <div className="card">
        <h2>Total que te deben{q ? ' (con esta búsqueda)' : ''}</h2>
        <p style={{ fontSize: '1.5rem', fontWeight: 700, margin: 0 }}>{formatoCOP(total)}</p>
        <p style={{ color: 'var(--text-muted)', fontSize: '0.75rem', margin: '4px 0 0' }}>
          {ordenes.length} {ordenes.length === 1 ? 'orden' : 'órdenes'} con saldo pendiente
        </p>
      </div>

      <div className="card">
        <form className="buscador-listado" action="/por-cobrar">
          <input
            type="search"
            name="q"
            defaultValue={q}
            aria-label="Buscar por cliente u orden"
            placeholder="Buscar por # de orden, cliente o teléfono"
          />
          <button type="submit" className="btn btn-primary">
            Buscar
          </button>
          {q ? (
            <a className="btn btn-secondary" href="/por-cobrar">
              Limpiar
            </a>
          ) : null}
        </form>

        {ordenes.length === 0 ? (
          <p className="empty-state">
            {q ? `No hay saldos pendientes que coincidan con “${q}”.` : 'Nadie te debe plata. ¡Todo al día!'}
          </p>
        ) : (
          <div className="tabla-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Cliente</th>
                  <th>Equipo</th>
                  <th>Estado</th>
                  <th>Presupuesto</th>
                  <th>Abonado</th>
                  <th>Saldo</th>
                  <th>Días</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {ordenes.map((o) => (
                  <tr key={o.id}>
                    <td>
                      <a href={`/reparaciones/${o.id}`}>#{o.numeroOrden}</a>
                    </td>
                    <td>
                      <a href={`/clientes/${o.clienteId}`}>{o.clienteNombre}</a>
                      <br />
                      <span style={{ color: 'var(--text-muted)', fontSize: '0.8125rem' }}>{o.clienteTelefono}</span>
                    </td>
                    <td>{o.equipo}</td>
                    <td>
                      <span className={`badge ${badgeClassParaEstado(o.estado)}`}>{ESTADO_LABELS[o.estado] ?? o.estado}</span>
                    </td>
                    <td>{formatoCOP(o.presupuesto)}</td>
                    <td>{formatoCOP(o.abonado)}</td>
                    <td>
                      <strong>{formatoCOP(o.saldo)}</strong>
                    </td>
                    <td>{o.diasDesdeIngreso}</td>
                    <td>
                      <BotonWhatsApp
                        pequeno
                        texto="Cobrar por WhatsApp"
                        telefono={o.clienteTelefono}
                        mensaje={mensajeCobroOrden({
                          taller,
                          clienteNombre: o.clienteNombre,
                          numeroOrden: o.numeroOrden,
                          equipo: o.equipo,
                          saldo: o.saldo,
                        })}
                      />
                    </td>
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
