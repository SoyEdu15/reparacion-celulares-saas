import type { NextRequest } from 'next/server';
import { requireDueno } from '@/lib/auth/guards';
import { esDiaValido } from '@/lib/fechas-bogota';
import { ENCABEZADOS_CLIENTES, lotesClientes, rangoReporte } from '@/server/services/reportes';
import { respuestaCsvPorLotes } from '@/lib/reportes/csv';

export async function GET(req: NextRequest) {
  const session = await requireDueno();
  const sp = req.nextUrl.searchParams;
  const desde = sp.get('desde');
  const hasta = sp.get('hasta');
  // Clientes: sin fechas salen todos (por lotes); con fechas, los registrados en ese rango.
  const rango = esDiaValido(desde) && esDiaValido(hasta) ? rangoReporte(desde, hasta) : null;
  return respuestaCsvPorLotes(
    ENCABEZADOS_CLIENTES,
    lotesClientes(session.user.tenantId, rango),
    rango ? `clientes_${rango.desdeDia}_a_${rango.hastaDia}.csv` : 'clientes.csv',
  );
}
