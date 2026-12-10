'use server';

import { Prisma } from '@prisma/client';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { requireDueno } from '@/lib/auth/guards';
import {
  crearTecnicoSchema,
  editarTecnicoSchema,
  restablecerPasswordSchema,
  toggleActivoSchema,
} from '@/lib/validation/usuario';
import {
  crearTecnico,
  editarUsuario,
  restablecerPasswordTecnico,
  toggleActivoUsuario,
} from '@/server/services/usuarios';

function esEmailDuplicado(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

export async function crearTecnicoAction(formData: FormData) {
  const session = await requireDueno();

  const parsed = crearTecnicoSchema.safeParse({
    nombre: formData.get('nombre'),
    email: formData.get('email'),
    password: formData.get('password'),
  });
  if (!parsed.success) {
    redirect(`/tecnicos?error=${encodeURIComponent(parsed.error.issues[0]?.message ?? 'Datos inválidos')}`);
  }

  try {
    await crearTecnico(session.user.tenantId, parsed.data);
  } catch (error) {
    if (esEmailDuplicado(error)) {
      redirect('/tecnicos?error=Ese%20email%20ya%20está%20en%20uso%20en%20este%20taller');
    }
    throw error;
  }

  revalidatePath('/tecnicos');
  redirect('/tecnicos?ok=1');
}

export async function editarTecnicoAction(formData: FormData) {
  const session = await requireDueno();

  const parsed = editarTecnicoSchema.safeParse({
    id: formData.get('id'),
    nombre: formData.get('nombre'),
    email: formData.get('email'),
    password: formData.get('password') ?? '',
  });
  if (!parsed.success) {
    redirect(`/tecnicos?error=${encodeURIComponent(parsed.error.issues[0]?.message ?? 'Datos inválidos')}`);
  }

  try {
    await editarUsuario(session.user.tenantId, {
      ...parsed.data,
      password: parsed.data.password || undefined,
    });
  } catch (error) {
    if (esEmailDuplicado(error)) {
      redirect('/tecnicos?error=Ese%20email%20ya%20está%20en%20uso%20en%20este%20taller');
    }
    if (esNoEncontrado(error)) {
      redirect('/tecnicos?error=Solo%20se%20puede%20editar%20a%20t%C3%A9cnicos');
    }
    throw error;
  }

  revalidatePath('/tecnicos');
  redirect('/tecnicos?ok=1');
}

export async function toggleActivoTecnicoAction(formData: FormData) {
  const session = await requireDueno();

  const parsed = toggleActivoSchema.safeParse({
    id: formData.get('id'),
    activo: formData.get('activo') === 'true',
  });
  if (!parsed.success) {
    redirect('/tecnicos?error=Datos%20inválidos');
  }

  const ok = await toggleActivoUsuario(session.user.tenantId, parsed.data.id, parsed.data.activo);
  if (!ok) redirect('/tecnicos?error=Solo%20se%20puede%20activar%20o%20desactivar%20a%20t%C3%A9cnicos');
  revalidatePath('/tecnicos');
  redirect('/tecnicos?ok=1');
}

/** Prisma P2025: el registro a actualizar no existe (o no cumple el filtro, p. ej. no es técnico). */
function esNoEncontrado(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: string }).code === 'P2025';
}

export type EstadoRestablecer =
  | { estado: 'inicial' }
  | { estado: 'error'; error: string }
  | { estado: 'ok'; nombre: string; password: string };

/**
 * Restablece la contraseña de un técnico y devuelve la temporal en el estado
 * del formulario (useActionState): se muestra una sola vez en pantalla al
 * dueño y nunca viaja en la URL ni queda guardada en claro.
 */
export async function restablecerPasswordAction(
  _prev: EstadoRestablecer,
  formData: FormData,
): Promise<EstadoRestablecer> {
  const session = await requireDueno();
  const parsed = restablecerPasswordSchema.safeParse({ id: formData.get('id') });
  if (!parsed.success) return { estado: 'error', error: 'Datos inválidos' };

  const resultado = await restablecerPasswordTecnico(session.user.tenantId, parsed.data.id);
  if (!resultado) return { estado: 'error', error: 'Solo se puede restablecer la contraseña de un técnico' };
  return { estado: 'ok', nombre: resultado.nombre, password: resultado.password };
}
