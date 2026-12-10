import { requireSession } from '@/lib/auth/guards';
import { buscarClientes, obtenerCliente } from '@/server/services/clientes';
import { listarUsuarios } from '@/server/services/usuarios';
import { withTenant } from '@/lib/rls';
import { hoyBogota } from '@/lib/fechas-bogota';
import { garantiasVigentesPorEquipos } from '@/server/services/garantias';
import { IngresoForm } from './ingreso-form';

export default async function IngresoPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; clienteId?: string }>;
}) {
  const session = await requireSession();
  const { q, clienteId: clienteIdParam } = await searchParams;
  const clienteId = clienteIdParam && /^[0-9a-f-]{36}$/i.test(clienteIdParam) ? clienteIdParam : undefined;

  const [tenant, resultados, clienteSeleccionado, usuarios] = await Promise.all([
    withTenant(session.user.tenantId, (tx) =>
      tx.tenant.findUniqueOrThrow({ where: { id: session.user.tenantId }, select: { diasCustodiaGratis: true, tarifaBodegajeDiaria: true } }),
    ),
    q ? buscarClientes(session.user.tenantId, q) : Promise.resolve([]),
    clienteId ? obtenerCliente(session.user.tenantId, clienteId) : Promise.resolve(null),
    listarUsuarios(session.user.tenantId),
  ]);
  const tecnicos = usuarios.filter((u) => u.rol === 'TECNICO' && u.activo);
  const garantiasCliente = clienteSeleccionado
    ? await garantiasVigentesPorEquipos(
        session.user.tenantId,
        clienteSeleccionado.equipos.map((e) => e.id),
      )
    : [];

  return (
    <>
      <div className="page-header">
        <h1>Nuevo ingreso de equipo</h1>
      </div>

      {!clienteSeleccionado ? (
        <>
          <div className="card">
            <h2>1. Cliente — buscar por teléfono o cédula</h2>
            <form className="form-grid" method="GET">
              <label className="form-field">
                Buscar
                <input name="q" defaultValue={q ?? ''} placeholder="Teléfono, cédula o nombre" />
              </label>
              <button type="submit" className="btn btn-secondary">
                Buscar
              </button>
            </form>
            {q ? (
              resultados.length === 0 ? (
                <p className="empty-state">Sin resultados para &quot;{q}&quot;. Puedes registrar un cliente nuevo abajo.</p>
              ) : (
                <table className="data-table" style={{ marginTop: 16 }}>
                  <thead>
                    <tr>
                      <th>Nombre</th>
                      <th>Teléfono</th>
                      <th>Cédula</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    {resultados.map((c) => (
                      <tr key={c.id}>
                        <td>{c.nombre}</td>
                        <td>{c.telefono}</td>
                        <td>{c.cedula ?? '—'}</td>
                        <td>
                          <a className="btn btn-primary" href={`/ingreso?clienteId=${c.id}`}>
                            Usar este cliente
                          </a>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )
            ) : null}
          </div>

          <div className="card">
            <h2>O registrar cliente nuevo</h2>
            <p style={{ color: 'var(--text-muted)', fontSize: '0.8125rem', marginTop: -8 }}>
              Se crea junto con el resto del ingreso — no hace falta un paso aparte.
            </p>
          </div>
        </>
      ) : (
        <div className="card">
          <h2>1. Cliente</h2>
          <p>
            <strong>{clienteSeleccionado.nombre}</strong> — {clienteSeleccionado.telefono}
          </p>
          <a href="/ingreso" className="btn btn-secondary">
            Cambiar cliente
          </a>
        </div>
      )}

      <IngresoForm
        cliente={
          clienteSeleccionado
            ? {
                id: clienteSeleccionado.id,
                nombre: clienteSeleccionado.nombre,
                equipos: clienteSeleccionado.equipos.map((e) => ({
                  id: e.id,
                  marca: e.marca,
                  modelo: e.modelo,
                  imei: e.imei,
                })),
              }
            : null
        }
        garantiasCliente={garantiasCliente}
        tecnicos={tecnicos.map((t) => ({ id: t.id, nombre: t.nombre }))}
        custodia={{ diasGratis: tenant.diasCustodiaGratis, tarifaDiaria: tenant.tarifaBodegajeDiaria }}
        hoy={hoyBogota()}
      />
    </>
  );
}
