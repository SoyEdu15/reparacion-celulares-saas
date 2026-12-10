import { NextResponse, type NextRequest } from 'next/server';
import { auth } from '@/lib/auth/tenant-auth';
import { garantiasVigentesPorImei } from '@/server/services/garantias';

/**
 * GET /ingreso/garantia?imei=... — usado por el formulario de ingreso para
 * avisar si el IMEI/serial que se está escribiendo tiene una garantía
 * vigente en el taller. Solo para usuarios con sesión; solo datos del taller
 * de la sesión (withTenant).
 */
export async function GET(request: NextRequest) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: 'Sin sesión' }, { status: 401 });
  }
  const imei = (request.nextUrl.searchParams.get('imei') ?? '').slice(0, 40);
  const garantias = await garantiasVigentesPorImei(session.user.tenantId, imei);
  return NextResponse.json({ garantias }, { headers: { 'Cache-Control': 'no-store' } });
}
