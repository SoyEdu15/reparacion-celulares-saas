'use server';

import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { requireDueno } from '@/lib/auth/guards';
import { cierreCajaSchema } from '@/lib/validation/cuentas';
import { guardarCierreCaja } from '@/server/services/caja';

export async function cerrarCajaAction(formData: FormData) {
  const session = await requireDueno();
  const parsed = cierreCajaSchema.safeParse({
    dia: formData.get('dia'),
    baseInicial: formData.get('baseInicial'),
    salidasEfectivo: formData.get('salidasEfectivo'),
    efectivoContado: formData.get('efectivoContado'),
    nota: formData.get('nota'),
  });
  const dia = typeof formData.get('dia') === 'string' ? String(formData.get('dia')) : '';
  if (!parsed.success) {
    redirect(`/caja?dia=${encodeURIComponent(dia)}&error=${encodeURIComponent(parsed.error.issues[0]?.message ?? 'Datos inválidos')}`);
  }
  await guardarCierreCaja(session.user.tenantId, session.user.id, parsed.data);
  revalidatePath('/caja');
  redirect(`/caja?dia=${parsed.data.dia}&ok=1`);
}
