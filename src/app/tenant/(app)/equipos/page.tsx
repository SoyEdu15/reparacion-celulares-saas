import { requireSession } from '@/lib/auth/guards';
import { listarEquipos } from '@/server/services/equipos';

export default async function EquiposPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; pagina?: string }>;
}) {
  const session = await requireSession();
  const sp = await searchParams;
  const q = (sp.q ?? '').slice(0, 100);
  const { equipos, total, pagina, paginas } = await listarEquipos(session.user.tenantId, {
    q,
    pagina: Number(sp.pagina) || 1,
  });
  // Enlaces que conservan la búsqueda.
  const url = (cambios: Record<string, string | number | undefined>) => {
    const p = new URLSearchParams();
    const todo = { q: q || undefined, ...cambios };
    for (const [k, v] of Object.entries(todo)) if (v !== undefined && v !== '' && !(k === 'pagina' && String(v) === '1')) p.set(k, String(v));
    const s = p.toString();
    return s ? `/equipos?${s}` : '/equipos';
  };

  return (
    <>
      <div className="page-header">
        <h1>Equipos</h1>
      </div>

      <div className="card">
        <form className="buscador-listado" action="/equipos">
          <input
            type="search"
            name="q"
            defaultValue={q}
            aria-label="Buscar equipos"
            placeholder="Buscar por IMEI, marca, modelo, color, cliente o teléfono"
          />
          <button type="submit" className="btn btn-primary">
            Buscar
          </button>
          {q ? (
            <a className="btn btn-secondary" href="/equipos">
              Limpiar
            </a>
          ) : null}
        </form>

        {equipos.length === 0 ? (
          <p className="empty-state">
            {q
              ? `No hay equipos que coincidan con “${q}”.`
              : 'Sin equipos registrados. Agrega equipos desde la ficha de un cliente.'}
          </p>
        ) : (
          <>
            <p className="listado-conteo">
              {total} {total === 1 ? 'equipo' : 'equipos'}
              {paginas > 1 ? ` · página ${pagina} de ${paginas}` : ''}
            </p>
            <div className="tabla-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Cliente</th>
                    <th>Marca</th>
                    <th>Modelo</th>
                    <th>Color</th>
                    <th>IMEI</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {equipos.map((e) => (
                    <tr key={e.id}>
                      <td>{e.cliente.nombre}</td>
                      <td>{e.marca}</td>
                      <td>{e.modelo}</td>
                      <td>{e.color ?? '—'}</td>
                      <td>{e.imei ?? '—'}</td>
                      <td>
                        <a className="btn btn-secondary" href={`/equipos/${e.id}`}>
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
                ) : (
                  <span />
                )}
                {pagina < paginas ? (
                  <a className="btn btn-secondary" href={url({ pagina: pagina + 1 })}>
                    Más antiguos →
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
