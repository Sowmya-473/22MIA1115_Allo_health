import Redis from "ioredis";

let redis: Redis | null = null;

export function getRedis(): Redis | null {
  if (!process.env.REDIS_URL) return null;
  if (redis) return redis;

  redis = new Redis(process.env.REDIS_URL, {
    maxRetriesPerRequest: 3,
    enableReadyCheck: false,
    lazyConnect: true,
  });

  redis.on("error", (err) => {
    console.error("[Redis] connection error:", err.message);
    redis = null; // reset so next call re-initialises
  });

  return redis;
}

/**
 * Acquire a Redis-based distributed lock.
 * Returns an unlock function, or null if the lock could not be acquired.
 *
 * Falls back gracefully when Redis is unavailable — callers must handle the
 * null case (e.g. fall back to a DB-level advisory lock).
 */
export async function acquireLock(
  key: string,
  ttlMs: number = 5000
): Promise<(() => Promise<void>) | null> {
  const client = getRedis();
  if (!client) return null;

  const lockKey = `lock:${key}`;
  const token = `${Date.now()}-${Math.random()}`;

  try {
    const result = await client.set(lockKey, token, "PX", ttlMs, "NX");
    if (result !== "OK") return null; // someone else holds the lock

    const unlock = async () => {
      // Lua script: only delete if we still own the lock
      const script = `
        if redis.call("get", KEYS[1]) == ARGV[1] then
          return redis.call("del", KEYS[1])
        else
          return 0
        end
      `;
      try {
        await client.eval(script, 1, lockKey, token);
      } catch {
        // ignore — lock will expire on its own
      }
    };

    return unlock;
  } catch {
    return null;
  }
}

/**
 * Store / retrieve idempotency records in Redis (TTL: 24 h).
 */
export async function getIdempotencyRecord(key: string): Promise<{
  statusCode: number;
  body: unknown;
} | null> {
  const client = getRedis();
  if (!client) return null;
  try {
    const raw = await client.get(`idem:${key}`);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export async function setIdempotencyRecord(
  key: string,
  statusCode: number,
  body: unknown
): Promise<void> {
  const client = getRedis();
  if (!client) return;
  try {
    await client.set(
      `idem:${key}`,
      JSON.stringify({ statusCode, body }),
      "EX",
      86400 // 24 hours
    );
  } catch {
    // ignore
  }
}
