import type { EstadoReparacion } from '@prisma/client';
import { requireSession } from '@/lib/auth/guards';
import { listarReparaciones } from '@/server/services/reparaciones';
import { ESTADO_LABELS, ESTADOS_ORDEN, badgeClassParaEstado } from '@/lib/estados-reparacion';

export default async function ReparacionesPage({
  searchParams,
}: {
  searchParams: Promise<{ estado?: string; q?: string; pagina?: string }>;
}) {
  const session = await requireSession();
  const sp = await searchParams;
  const estado = sp.estado && sp.estado in ESTADO_LABELS ? (sp.estado as EstadoReparacion) : undefined;
  const q = (sp.q ?? '').slice(0, 100);
  const { reparaciones, total, pagina, paginas } = await listarReparaciones(session.user.tenantId, {
    estado,
    q,
    pagina: Number(sp.pagina) || 1,
  });
  // Enlaces que conservan la búsqueda y el filtro.
  const url = (cambios: Record<string, string | number | undefined>) => {
    const p = new URLSearchParams();
    const todo = { estado, q: q || undefined, ...cambios };
    for (const [k, v] of Object.entries(todo)) if (v !== undefined && v !== '' && !(k === 'pagina' && String(v) === '1')) p.set(k, String(v));
    const s = p.toString();
    return s ? `/reparaciones?${s}` : '/reparaciones';
  };

  return (
    <>
      <div className="page-header">
        <h1>Reparaciones</h1>
      </div>

      <div className="card">
        <form className="buscador-listado" action="/reparaciones">
          {estado ? <input type="hidden" name="estado" value={estado} /> : null}
          <input
            type="search"
            name="q"
            defaultValue={q}
            aria-label="Buscar reparaciones"
            placeholder="Buscar por # de orden, cliente, teléfono, marca, modelo o IMEI"
          />
          <button type="submit" className="btn btn-primary">
            Buscar
          </button>
          {q ? (
            <a className="btn btn-secondary" href={url({ q: undefined, pagina: undefined })}>
              Limpiar
            </a>
          ) : null}
        </form>
        <div className="filtros-estado" style={{ marginBottom: reparaciones.length ? 16 : 0 }}>
          <a href={url({ estado: undefined, pagina: undefined })} className={`btn ${!estado ? 'btn-primary' : 'btn-secondary'}`}>
            Todas
          </a>
          {ESTADOS_ORDEN.map((e) => (
            <a key={e} href={url({ estado: e, pagina: undefined })} className={`btn ${estado === e ? 'btn-primary' : 'btn-secondary'}`}>
              {ESTADO_LABELS[e]}
            </a>
          ))}
        </div>

        {reparaciones.length === 0 ? (
          <p className="empty-state">{q ? `No hay reparaciones que coincidan con “${q}”.` : 'No hay reparaciones con este filtro.'}</p>
        ) : (
          <>
          <p className="listado-conteo">
            {total} {total === 1 ? 'reparación' : 'reparaciones'}
            {paginas > 1 ? ` · página ${pagina} de ${paginas}` : ''}
          </p>
          <div className="tabla-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Cliente</th>
                <th>Equipo</th>
                <th>Estado</th>
                <th>Técnico</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {reparaciones.map((r) => (
                <tr key={r.id}>
                  <td>{r.numeroOrden}</td>
                  <td>{r.cliente.nombre}</td>
                  <td>
                    {r.equipo.marca} {r.equipo.modelo}
                  </td>
                  <td>
                    <span className={`badge ${badgeClassParaEstado(r.estado)}`}>{ESTADO_LABELS[r.estado] ?? r.estado}</span>
                  </td>
                  <td>{r.tecnicoAsignado?.nombre ?? '—'}</td>
                  <td>
                    <a className="btn btn-secondary" href={`/reparaciones/${r.id}`}>
                      Ver
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
          {paginas > 1 ? (
            <nav className="paginacion" aria-label="Páginas">
              {pagina > 1 ? (
                <a className="btn btn-secondary" href={url({ pagina: pagina - 1 })}>
                  ← Anteriores
                </a>
              ) : null}
              {pagina < paginas ? (
                <a className="btn btn-secondary" href={url({ pagina: pagina + 1 })}>
                  Más antiguas →
                </a>
              ) : null}
            </nav>
          ) : null}
          </>
        )}
      </div>
    </>
  );
}
