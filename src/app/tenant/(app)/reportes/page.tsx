import { requireDueno } from '@/lib/auth/guards';
import { hoyBogota } from '@/lib/fechas-bogota';
import { rangoReporte } from '@/server/services/reportes';

export default async function ReportesPage() {
  await requireDueno();
  // Por defecto, los últimos 12 meses (lo mismo que usan los reportes si no reciben fechas).
  const { desdeDia, hastaDia } = rangoReporte();
  const hoy = hoyBogota();

  return (
    <>
      <div className="page-header">
        <h1>Reportes</h1>
      </div>

      <div className="card">
        <h2>Exportar a CSV</h2>
        <p style={{ color: 'var(--text-muted)', fontSize: '0.8125rem', marginTop: -8, marginBottom: 16 }}>
          Elige las fechas y descarga; se abren en Excel o Google Sheets. Reparaciones se filtran por fecha de ingreso y
          facturas por fecha de emisión. Clientes sale completo.
        </p>
        <form method="get" className="filtros-inline">
          <label className="form-field">
            Desde
            <input type="date" name="desde" defaultValue={desdeDia} max={hoy} required />
          </label>
          <label className="form-field">
            Hasta
            <input type="date" name="hasta" defaultValue={hastaDia} max={hoy} required />
          </label>
          <button type="submit" className="btn btn-primary" formAction="/reportes/reparaciones">
            Reparaciones
          </button>
          <button type="submit" className="btn btn-primary" formAction="/reportes/facturas">
            Facturas
          </button>
          <a className="btn btn-secondary" href="/reportes/clientes">
            Clientes (todos)
          </a>
        </form>
      </div>
    </>
  );
}
