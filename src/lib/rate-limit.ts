import Redis from 'ioredis';

declare global {
  // eslint-disable-next-line no-var
  var __redis: Redis | undefined;
}

function getRedis(): Redis {
  if (!globalThis.__redis) {
    globalThis.__redis = new Redis(process.env.REDIS_URL as string);
  }
  return globalThis.__redis;
}

/**
 * Contador de ventana fija en Redis. true = permitido, false = bloqueado.
 * Usado en login (ambos pasos) y endpoints públicos (sección 7). No es
 * pensado para runtime Edge — solo Node.js (route handlers, server actions).
 */
export async function checkRateLimit(
  key: string,
  limit: number,
  windowSeconds: number,
  contar = true,
): Promise<boolean> {
  const redis = getRedis();
  const fullKey = `ratelimit:${key}`;
  if (!contar) {
    // Solo consulta: el llamador suma con sumarRateLimit cuando el intento falla.
    return Number((await redis.get(fullKey)) ?? 0) < limit;
  }
  const count = await redis.incr(fullKey);
  if (count === 1) {
    await redis.expire(fullKey, windowSeconds);
  }
  return count <= limit;
}

/** Suma un intento fallido a la ventana. */
export async function sumarRateLimit(key: string, windowSeconds: number): Promise<void> {
  const redis = getRedis();
  const fullKey = `ratelimit:${key}`;
  const count = await redis.incr(fullKey);
  if (count === 1) await redis.expire(fullKey, windowSeconds);
}

/** Borra el contador (por ejemplo, tras un inicio de sesión correcto). */
export async function borrarRateLimit(key: string): Promise<void> {
  await getRedis().del(`ratelimit:${key}`);
}
