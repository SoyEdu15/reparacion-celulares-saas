import { randomInt } from 'node:crypto';
import { hash, verify } from '@node-rs/argon2';
import { withTenant } from '@/lib/rls';

export function listarUsuarios(tenantId: string) {
  return withTenant(tenantId, (tx) =>
    tx.usuario.findMany({
      orderBy: [{ activo: 'desc' }, { nombre: 'asc' }],
      // Nunca el hash de la contraseña: esta lista llega a páginas y formularios.
      select: { id: true, rol: true, nombre: true, email: true, activo: true, createdAt: true, updatedAt: true },
    }),
  );
}

export function obtenerUsuario(tenantId: string, id: string) {
  return withTenant(tenantId, (tx) => tx.usuario.findUnique({ where: { id } }));
}

export async function crearTecnico(tenantId: string, data: { nombre: string; email: string; password: string }) {
  const passwordHash = await hash(data.password);
  return withTenant(tenantId, (tx) =>
    tx.usuario.create({
      data: {
        tenantId,
        rol: 'TECNICO',
        nombre: data.nombre,
        email: data.email,
        passwordHash,
      },
    }),
  );
}

export async function editarUsuario(
  tenantId: string,
  data: { id: string; nombre: string; email: string; password?: string },
) {
  const passwordHash = data.password ? await hash(data.password) : undefined;
  // Desde Técnicos solo se edita a técnicos: el dueño cambia sus datos en su
  // perfil (con su contraseña actual), no por esta vía.
  return withTenant(tenantId, (tx) =>
    tx.usuario.update({
      where: { id: data.id, rol: 'TECNICO' },
      data: {
        nombre: data.nombre,
        email: data.email,
        ...(passwordHash ? { passwordHash } : {}),
      },
    }),
  );
}

/**
 * Cambio de contraseña por el propio usuario (dueño o técnico) — exige la
 * contraseña actual para confirmar que quien la cambia es el dueño de la
 * cuenta, no solo alguien con la sesión abierta en el equipo.
 */
export async function cambiarPasswordPropia(
  tenantId: string,
  usuarioId: string,
  passwordActual: string,
  passwordNueva: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const usuario = await withTenant(tenantId, (tx) => tx.usuario.findUnique({ where: { id: usuarioId } }));
  if (!usuario) {
    return { ok: false, error: 'Usuario no encontrado' };
  }

  const valida = await verify(usuario.passwordHash, passwordActual);
  if (!valida) {
    return { ok: false, error: 'La contraseña actual no es correcta' };
  }

  const passwordHash = await hash(passwordNueva);
  await withTenant(tenantId, (tx) => tx.usuario.update({ where: { id: usuarioId }, data: { passwordHash } }));
  return { ok: true };
}

/**
 * No hay borrado duro: los usuarios quedan referenciados como
 * recibido_por/diagnosticado_por/etc. en reparaciones e historial_estados
 * (auditoría). "Eliminar" un técnico se implementa como desactivar
 * (activo = false) — deja de poder loguearse pero el historial se conserva.
 */
export async function toggleActivoUsuario(tenantId: string, id: string, activo: boolean): Promise<boolean> {
  // Nunca al dueño: desactivarlo dejaría el taller sin nadie que pueda entrar.
  const r = await withTenant(tenantId, (tx) =>
    tx.usuario.updateMany({ where: { id, rol: 'TECNICO' }, data: { activo } }),
  );
  return r.count > 0;
}

/**
 * Contraseña temporal legible para dictarla o copiarla: `abcd-efgh-2345`
 * (14 caracteres, sin letras/números que se confunden como l/1, o/0). Cumple
 * la política de contraseñas (letras y números).
 */
export function generarPasswordTemporal(): string {
  const letras = 'abcdefghjkmnpqrstuvwxyz';
  const numeros = '23456789';
  const tomar = (fuente: string, n: number) =>
    Array.from({ length: n }, () => fuente[randomInt(fuente.length)]).join('');
  return `${tomar(letras, 4)}-${tomar(letras, 4)}-${tomar(numeros, 4)}`;
}

/**
 * El dueño le restablece la contraseña a un técnico que la olvidó: se genera
 * una temporal aleatoria y se devuelve para mostrarla una sola vez. Solo
 * aplica a técnicos (el dueño cambia la suya desde su perfil). Devuelve null
 * si el usuario no existe o no es técnico.
 */
export async function restablecerPasswordTecnico(
  tenantId: string,
  id: string,
): Promise<{ nombre: string; password: string } | null> {
  const password = generarPasswordTemporal();
  const passwordHash = await hash(password);
  return withTenant(tenantId, async (tx) => {
    const usuario = await tx.usuario.findFirst({ where: { id, rol: 'TECNICO' }, select: { id: true, nombre: true } });
    if (!usuario) return null;
    await tx.usuario.update({ where: { id: usuario.id }, data: { passwordHash } });
    return { nombre: usuario.nombre, password };
  });
}
