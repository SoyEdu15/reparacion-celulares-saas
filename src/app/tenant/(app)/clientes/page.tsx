import { requireSession } from '@/lib/auth/guards';
import { listarClientes } from '@/server/services/clientes';
import { crearClienteAction } from './actions';

export default async function ClientesPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; pagina?: string; error?: string }>;
}) {
  const session = await requireSession();
  const sp = await searchParams;
  const q = (sp.q ?? '').slice(0, 100);
  const error = sp.error;
  const { clientes, total, pagina, paginas } = await listarClientes(session.user.tenantId, {
    q,
    pagina: Number(sp.pagina) || 1,
  });
  // Enlaces que conservan la búsqueda.
  const url = (cambios: Record<string, string | number | undefined>) => {
    const p = new URLSearchParams();
    const todo = { q: q || undefined, ...cambios };
    for (const [k, v] of Object.entries(todo)) if (v !== undefined && v !== '' && !(k === 'pagina' && String(v) === '1')) p.set(k, String(v));
    const s = p.toString();
    return s ? `/clientes?${s}` : '/clientes';
  };

  return (
    <>
      <div className="page-header">
        <h1>Clientes</h1>
      </div>

      {error ? <p className="form-error">{error}</p> : null}

      {/* Abierto de una vez si hubo un error al crear, o si todavía no hay clientes. */}
      <details className="card" open={Boolean(error) || (total === 0 && !q)}>
        <summary className="card-summary">+ Nuevo cliente</summary>
        <form action={crearClienteAction} className="form-grid" style={{ marginTop: 16 }}>
          <label className="form-field">
            Nombre
            <input name="nombre" required maxLength={160} />
          </label>
          <label className="form-field">
            Teléfono
            <div className="input-prefijo">
              <span className="input-prefijo-tag">+57</span>
              <input name="telefono" required inputMode="numeric" maxLength={10} placeholder="3001234567" />
            </div>
          </label>
          <label className="form-field">
            Cédula (opcional)
            <input name="cedula" />
          </label>
          <label className="form-field">
            Email (opcional)
            <input name="email" type="email" />
          </label>
          <button type="submit" className="btn btn-primary">
            Crear
          </button>
        </form>
      </details>

      <div className="card">
        <form className="buscador-listado" action="/clientes">
          <input
            type="search"
            name="q"
            defaultValue={q}
            aria-label="Buscar clientes"
            placeholder="Buscar por nombre, teléfono o cédula"
          />
          <button type="submit" className="btn btn-primary">
            Buscar
          </button>
          {q ? (
            <a className="btn btn-secondary" href="/clientes">
              Limpiar
            </a>
          ) : null}
        </form>

        {clientes.length === 0 ? (
          <p className="empty-state">{q ? `No hay clientes que coincidan con “${q}”.` : 'Todavía no hay clientes.'}</p>
        ) : (
          <>
            <p className="listado-conteo">
              {total} {total === 1 ? 'cliente' : 'clientes'}
              {paginas > 1 ? ` · página ${pagina} de ${paginas}` : ''}
            </p>
            <div className="tabla-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Nombre</th>
                    <th>Teléfono</th>
                    <th>Cédula</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {clientes.map((c) => (
                    <tr key={c.id}>
                      <td>{c.nombre}</td>
                      <td>{c.telefono}</td>
                      <td>{c.cedula ?? '—'}</td>
                      <td>
                        <a className="btn btn-secondary" href={`/clientes/${c.id}`}>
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
