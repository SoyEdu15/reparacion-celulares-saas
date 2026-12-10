import type { NextRequest } from 'next/server';
import { requireDueno } from '@/lib/auth/guards';
import { ENCABEZADOS_REPARACIONES, lotesReparaciones, rangoReporte } from '@/server/services/reportes';
import { respuestaCsvPorLotes } from '@/lib/reportes/csv';

export async function GET(req: NextRequest) {
  const session = await requireDueno();
  const sp = req.nextUrl.searchParams;
  const rango = rangoReporte(sp.get('desde'), sp.get('hasta'));
  return respuestaCsvPorLotes(
    ENCABEZADOS_REPARACIONES,
    lotesReparaciones(session.user.tenantId, rango),
    `reparaciones_${rango.desdeDia}_a_${rango.hastaDia}.csv`,
  );
}
