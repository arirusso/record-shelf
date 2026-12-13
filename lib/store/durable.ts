// Durable storage for the Discogs facts: a private Vercel Blob store. Vercel's runtime cache can
// drop anything at any time (and did), and refilling it takes half an hour of rate-limited calls.
// Optional: without a connected Blob store, the facts live in the runtime cache alone.

import { BlobPreconditionFailedError, get, put } from "@vercel/blob";

export const durableConfigured = () =>
  !!(process.env.BLOB_STORE_ID || process.env.BLOB_READ_WRITE_TOKEN) &&
  !(process.env.LOCAL_CACHE_FILE && !process.env.VERCEL);

// Previews get their own copy, so a branch can't damage production's.
const pathOf = (key: string) => `facts/${process.env.VERCEL_ENV ?? "development"}/${key}.json`;
const TIMEOUT_MS = 10_000;

/** The stored value and its version, or null if it was never written. Throws if the store can't be read. */
export async function durableRead<T>(key: string): Promise<{ value: T; etag: string } | null> {
  const res = await get(pathOf(key), {
    access: "private",
    useCache: false,
    abortSignal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res) return null;
  if (res.statusCode !== 200) throw new Error(`unexpected status ${res.statusCode} reading ${key}`);
  return { value: (await new Response(res.stream).json()) as T, etag: res.blob.etag };
}

/**
 * Writes the value. With an etag, only if nobody wrote since that version was read; with null, only
 * if it doesn't exist yet; with "overwrite", always. Returns false if someone else wrote first.
 */
export async function durableWrite(key: string, value: unknown, version: string | null | "overwrite"): Promise<boolean> {
  try {
    await put(pathOf(key), JSON.stringify(value), {
      access: "private",
      contentType: "application/json",
      abortSignal: AbortSignal.timeout(TIMEOUT_MS),
      ...(version === null ? { allowOverwrite: false } : version === "overwrite" ? { allowOverwrite: true } : { ifMatch: version }),
    });
    return true;
  } catch (err) {
    if (err instanceof BlobPreconditionFailedError) return false;
    // The SDK has no error class of its own for "this pathname is taken", so look.
    if (version === null && (await durableRead(key).catch(() => null))) return false;
    throw err;
  }
}
