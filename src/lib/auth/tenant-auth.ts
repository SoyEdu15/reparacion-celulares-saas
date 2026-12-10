import { cache } from 'react';
import NextAuth, { CredentialsSignin } from 'next-auth';
import Credentials from 'next-auth/providers/credentials';
import { verify } from '@node-rs/argon2';
import { dbAdmin } from '@/lib/db';
import { withTenant } from '@/lib/rls';
import { borrarRateLimit, checkRateLimit, sumarRateLimit } from '@/lib/rate-limit';

/** Demasiados intentos fallidos: la pantalla de login lo dice en vez de "contraseña incorrecta". */
class LoginBloqueado extends CredentialsSignin {
  override code = 'bloqueado';
}

function resolveSubdominio(host: string | null, cookie: string | null): string | null {
  const hostname = (host ?? '').split(':')[0] ?? '';
  const rootDomain = (process.env.PLATFORM_ROOT_DOMAIN ?? 'localhost:3000').split(':')[0];
  const suffix = `.${rootDomain}`;
  if (hostname.endsWith(suffix)) {
    const subdominio = hostname.slice(0, -suffix.length);
    return subdominio && !subdominio.includes('.') ? subdominio : null;
  }
  if (hostname === rootDomain || hostname === 'localhost' || hostname === '127.0.0.1') return null;
  // Modo dominio único (túnel, ver src/proxy.ts): el taller viene de la cookie
  // que deja el enlace `?taller=`. Igual que con el subdominio, solo elige a
  // qué taller se intenta entrar; las credenciales se validan contra ese taller.
  const m = /(?:^|;\s*)taller=([a-z0-9-]{1,63})(?:;|$)/.exec(cookie ?? '');
  return m?.[1] ?? null;
}

const { handlers, auth: authJwt, signIn, signOut } = NextAuth({
  secret: process.env.AUTH_SECRET,
  trustHost: true,
  session: { strategy: 'jwt' },
  cookies: {
    sessionToken: {
      name: 'tenant-session-token',
      options: {
        httpOnly: true,
        sameSite: 'lax',
        path: '/',
        secure: process.env.NODE_ENV === 'production',
      },
    },
  },
  pages: {
    signIn: '/login',
  },
  providers: [
    Credentials({
      credentials: {
        email: { label: 'Email', type: 'email' },
        password: { label: 'Contraseña', type: 'password' },
      },
      authorize: async (credentials, request) => {
        // El tenant NUNCA sale de `credentials` (eso vendría del cliente).
        // Se re-deriva del Host de la request, igual que en el middleware —
        // es la misma resolución del Paso 1, hecha de nuevo del lado del
        // servidor para no confiar en nada que haya viajado desde el form.
        const subdominio = resolveSubdominio(request.headers.get('host'), request.headers.get('cookie'));
        if (!subdominio) return null;

        const tenant = await dbAdmin.tenant.findUnique({ where: { subdominio } });
        if (!tenant || tenant.estado !== 'ACTIVO') return null;

        const email = typeof credentials?.email === 'string' ? credentials.email.toLowerCase().trim() : null;
        const password = typeof credentials?.password === 'string' ? credentials.password : null;
        if (!email || !password) return null;

        // Solo cuentan los intentos FALLIDOS, y entrar bien borra el contador:
        // así un dueño que se equivoca una vez no queda bloqueado al acertar.
        const rateLimitKey = `login:${tenant.id}:${email}`;
        const permitido = await checkRateLimit(rateLimitKey, 5, 300, false);
        if (!permitido) throw new LoginBloqueado();

        const usuario = await withTenant(tenant.id, (tx) =>
          tx.usuario.findUnique({ where: { tenantId_email: { tenantId: tenant.id, email } } }),
        );
        const valid = usuario?.activo ? await verify(usuario.passwordHash, password) : false;
        if (!usuario || !valid) {
          await sumarRateLimit(rateLimitKey, 300);
          return null;
        }
        await borrarRateLimit(rateLimitKey);

        return {
          id: usuario.id,
          name: usuario.nombre,
          email: usuario.email,
          tenantId: usuario.tenantId,
          rol: usuario.rol,
        };
      },
    }),
  ],
  callbacks: {
    jwt: async ({ token, user }) => {
      if (user) {
        token.userId = user.id as string;
        token.tenantId = user.tenantId;
        token.rol = user.rol;
      }
      return token;
    },
    session: async ({ session, token }) => {
      session.user.id = token.userId;
      session.user.tenantId = token.tenantId;
      session.user.rol = token.rol;
      return session;
    },
  },
});

export { handlers, signIn, signOut };

/**
 * Sesión del taller, revalidada contra la base en cada pedido: el JWT solo
 * dice quién inició sesión, no si todavía puede entrar. Si el dueño desactivó
 * al usuario, el taller fue suspendido o el usuario ya no existe, la sesión
 * deja de valer en ese mismo momento (antes duraba hasta 30 días). El rol, el
 * nombre y el email salen de la base, así un cambio se nota sin volver a entrar.
 * `cache` hace que la consulta corra una sola vez por pedido.
 */
export const auth = cache(async () => {
  const session = await authJwt();
  if (!session?.user?.id || !session.user.tenantId) return null;
  const [usuario, tenant] = await Promise.all([
    withTenant(session.user.tenantId, (tx) =>
      tx.usuario.findUnique({
        where: { id: session.user.id },
        select: { activo: true, rol: true, nombre: true, email: true, tenantId: true },
      }),
    ),
    dbAdmin.tenant.findUnique({ where: { id: session.user.tenantId }, select: { estado: true } }),
  ]);
  if (!usuario || !usuario.activo || usuario.tenantId !== session.user.tenantId || tenant?.estado !== 'ACTIVO') {
    return null;
  }
  session.user.rol = usuario.rol;
  session.user.name = usuario.nombre;
  session.user.email = usuario.email;
  return session;
});
