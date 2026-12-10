import { notFound } from 'next/navigation';
import { requireSession } from '@/lib/auth/guards';
import { obtenerCliente } from '@/server/services/clientes';
import { quitarPrefijoPais } from '@/lib/validation/telefono';
import { editarClienteAction } from '../actions';
import { crearEquipoAction } from '../../equipos/actions';
import { getCurrentTenant } from '@/lib/tenant-context';
import { netoPagado } from '@/server/services/pagos-reparacion';
import { ESTADO_LABELS, badgeClassParaEstado } from '@/lib/estados-reparacion';
import { formatoCOP } from '@/lib/cuentas-labels';
import { mensajeCobroCliente, mensajeSaludo, nombreTaller } from '@/lib/whatsapp';
import { BotonWhatsApp } from '@/components/tenant/boton-whatsapp';

const ESTADOS_SIN_COBRO = new Set(['NO_REPARABLE', 'CANCELADO']);

export default async function ClienteDetallePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string; ok?: string }>;
}) {
  const session = await requireSession();
  const [{ id }, { error, ok }] = await Promise.all([params, searchParams]);
  const [cliente, tenant] = await Promise.all([obtenerCliente(session.user.tenantId, id), getCurrentTenant()]);

  if (!cliente) {
    notFound();
  }

  const ordenes = cliente.reparaciones.map((r) => {
    const presupuesto = r.facturas[0]?.total ?? r.presupuestoFinal ?? r.presupuestoEstimado;
    const saldo =
      presupuesto != null && !ESTADOS_SIN_COBRO.has(r.estado) ? Math.max(0, presupuesto - netoPagado(r.pagos)) : null;
    return { ...r, presupuesto, saldo };
  });
  const conSaldo = ordenes.filter((o) => o.saldo != null && o.saldo > 0);
  const totalDebe = conSaldo.reduce((s, o) => s + (o.saldo ?? 0), 0);

  return (
    <>
      <div className="page-header">
        <h1>{cliente.nombre}</h1>
        <BotonWhatsApp
          telefono={cliente.telefono}
          texto={conSaldo.length > 0 ? 'Cobrar por WhatsApp' : 'Escribir por WhatsApp'}
          mensaje={
            conSaldo.length > 0
              ? mensajeCobroCliente({
                  taller: nombreTaller(tenant),
                  clienteNombre: cliente.nombre,
                  ordenes: conSaldo.map((o) => ({ numeroOrden: o.numeroOrden, saldo: o.saldo ?? 0 })),
                })
              : mensajeSaludo(cliente.nombre, nombreTaller(tenant))
          }
        />
      </div>

      {error ? <p className="form-error">{error}</p> : null}
      {ok ? <p className="form-success">Guardado.</p> : null}

      <div className="card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 12, flexWrap: 'wrap' }}>
          <h2>Órdenes ({ordenes.length})</h2>
          <p style={{ margin: 0 }}>
            Debe: <strong style={{ color: totalDebe > 0 ? 'var(--danger)' : undefined }}>{formatoCOP(totalDebe)}</strong>
          </p>
        </div>
        {ordenes.length === 0 ? (
          <p className="empty-state">Este cliente todavía no tiene órdenes.</p>
        ) : (
          <div className="tabla-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Equipo</th>
                  <th>Estado</th>
                  <th>Recibido</th>
                  <th>Presupuesto</th>
                  <th>Saldo</th>
                </tr>
              </thead>
              <tbody>
                {ordenes.map((o) => (
                  <tr key={o.id}>
                    <td>
                      <a href={`/reparaciones/${o.id}`}>#{o.numeroOrden}</a>
                    </td>
                    <td>
                      {o.equipo.marca} {o.equipo.modelo}
                    </td>
                    <td>
                      <span className={`badge ${badgeClassParaEstado(o.estado)}`}>{ESTADO_LABELS[o.estado] ?? o.estado}</span>
                    </td>
                    <td>{new Date(o.fechaRecibido).toLocaleDateString('es-CO', { dateStyle: 'medium' })}</td>
                    <td>{formatoCOP(o.presupuesto)}</td>
                    <td>{o.saldo != null && o.saldo > 0 ? <strong>{formatoCOP(o.saldo)}</strong> : o.saldo === 0 ? 'Pagado' : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="card">
        <h2>Datos del cliente</h2>
        <form action={editarClienteAction} className="form-grid">
          <input type="hidden" name="id" value={cliente.id} />
          <label className="form-field">
            Nombre
            <input name="nombre" required maxLength={160} defaultValue={cliente.nombre} />
          </label>
          <label className="form-field">
            Teléfono
            <div className="input-prefijo">
              <span className="input-prefijo-tag">+57</span>
              <input
                name="telefono"
                required
                inputMode="numeric"
                maxLength={10}
                defaultValue={quitarPrefijoPais(cliente.telefono)}
              />
            </div>
          </label>
          <label className="form-field">
            Cédula
            <input name="cedula" defaultValue={cliente.cedula ?? ''} />
          </label>
          <label className="form-field">
            Email
            <input name="email" type="email" defaultValue={cliente.email ?? ''} />
          </label>
          <button type="submit" className="btn btn-primary">
            Guardar
          </button>
        </form>
      </div>

      <div className="card">
        <h2>Agregar equipo</h2>
        <form action={crearEquipoAction} className="form-grid">
          <input type="hidden" name="clienteId" value={cliente.id} />
          <label className="form-field">
            Marca
            <input name="marca" required />
          </label>
          <label className="form-field">
            Modelo
            <input name="modelo" required />
          </label>
          <label className="form-field">
            Color
            <input name="color" />
          </label>
          <label className="form-field">
            IMEI/Serial
            <input name="imei" />
          </label>
          <button type="submit" className="btn btn-primary">
            Agregar
          </button>
        </form>
      </div>

      <div className="card">
        <h2>Equipos</h2>
        {cliente.equipos.length === 0 ? (
          <p className="empty-state">Sin equipos registrados.</p>
        ) : (
          <table className="data-table">
            <thead>
              <tr>
                <th>Marca</th>
                <th>Modelo</th>
                <th>IMEI</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {cliente.equipos.map((e) => (
                <tr key={e.id}>
                  <td>{e.marca}</td>
                  <td>{e.modelo}</td>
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
        )}
      </div>
    </>
  );
}
