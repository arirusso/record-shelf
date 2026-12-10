// Two levels: this instance's memory (instant), then Vercel's runtime cache (shared, survives
// redeploys, may evict). Everything stored here can be rebuilt from Discogs.

import { getCache, type RuntimeCache } from "@vercel/functions";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const PREFIX = "record-shelf:v1:";
const memory = new Map<string, { value: unknown; until: number }>();

// Local development only: LOCAL_CACHE_FILE keeps the cache in a JSON file so a restart doesn't
// mean a 30-minute refill. On Vercel this is unset and the runtime cache is used.
function fileCache(path: string): RuntimeCache {
  const data: Record<string, unknown> = existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : {};
  const save = () => writeFileSync(path, JSON.stringify(data));
  return {
    get: async (k) => data[k] ?? null,
    set: async (k, v) => void ((data[k] = v), save()),
    delete: async (k) => void (delete data[k], save()),
    expireTag: async () => {},
  };
}
let local: RuntimeCache | undefined;
const store = (): RuntimeCache =>
  process.env.LOCAL_CACHE_FILE && !process.env.VERCEL
    ? (local ??= fileCache(process.env.LOCAL_CACHE_FILE))
    : getCache();

export async function cacheGet<T>(key: string, memoryMs: number): Promise<T | null> {
  const hit = memory.get(key);
  if (hit && hit.until > Date.now()) return hit.value as T;
  try {
    const value = (await store().get(PREFIX + key)) as T | null;
    if (value !== null) memory.set(key, { value, until: Date.now() + memoryMs });
    return value;
  } catch (err) {
    console.warn(`runtime cache read failed for ${key}:`, err);
    return hit ? (hit.value as T) : null;
  }
}

export async function cacheSet(key: string, value: unknown, ttlSeconds: number, memoryMs: number) {
  memory.set(key, { value, until: Date.now() + memoryMs });
  try {
    await store().set(PREFIX + key, value, { ttl: ttlSeconds, name: key });
  } catch (err) {
    console.warn(`runtime cache write failed for ${key}:`, err);
  }
}

/** Forgets the in-memory copy so the next read goes to the shared cache. */
export function forgetLocal(key: string) {
  memory.delete(key);
}

export const DAY = 24 * 60 * 60;
