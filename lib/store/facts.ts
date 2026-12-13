// Slow-moving Discogs facts, each kind kept as one entry. The durable copy (lib/store/durable.ts)
// is the real one when it's set up; the runtime cache is the fallback.

import type { ArtistFacts, NamedRef, ReleaseCredits } from "../types";
import { DiscogsError, discogsGet, type GetOptions } from "../discogs/client";
import { cacheGet, cacheSet, DAY } from "./cache";
import { durableConfigured, durableRead, durableWrite } from "./durable";

interface Blob<T> {
  entries: Record<string, T>;
  /** When this copy was started from nothing. A recent date on an old install means it was lost. */
  since?: string;
}
type Source = "durable" | "runtime cache";

const MEMORY_MS = 60_000;
const TTL_DAYS = 365;

export class FactStore<T> {
  private memory: { blob: Blob<T>; until: number } | undefined;
  private source: Source = "runtime cache";
  private problem: string | undefined;

  constructor(private key: string) {}

  async load(): Promise<Map<number, T>> {
    if (!this.memory || this.memory.until <= Date.now()) {
      const blob = await this.read();
      // A failed read looks empty; what this instance already knew is better than nothing.
      if (blob || !this.memory) this.remember(blob ?? { entries: {} });
    }
    return new Map(Object.entries(this.memory!.blob.entries).map(([id, v]) => [Number(id), v]));
  }

  /** Re-reads the shared copy before writing so two instances don't drop each other's work. */
  async merge(found: Map<number, T>) {
    if (found.size === 0) return;
    const fresh = Object.fromEntries(found) as Record<string, T>;
    const blob = (await this.writeDurable(fresh)) ?? this.combine(await this.fromCache(), fresh);
    this.remember(blob);
    await cacheSet(this.key, blob, TTL_DAYS * DAY, 0);
  }

  status() {
    return {
      entries: Object.keys(this.memory?.blob.entries ?? {}).length,
      startedEmptyAt: this.memory?.blob.since,
      source: this.source,
      problem: this.problem,
    };
  }

  private remember(blob: Blob<T>) {
    this.memory = { blob, until: Date.now() + MEMORY_MS };
  }

  private combine(base: Blob<T> | null, fresh: Record<string, T>): Blob<T> {
    const since = base ? base.since : new Date().toISOString();
    return { entries: { ...base?.entries, ...fresh }, ...(since ? { since } : {}) };
  }

  private fromCache() {
    return cacheGet<Blob<T>>(this.key, 0);
  }

  private async read(): Promise<Blob<T> | null> {
    if (durableConfigured()) {
      try {
        const stored = await durableRead<Blob<T>>(this.key);
        this.use("durable");
        if (stored) return stored.value;
      } catch (err) {
        this.use("runtime cache", err);
        return this.fromCache();
      }
      // First use of the durable store: start it from whatever the cache still has.
      const cached = await this.fromCache();
      return cached && Object.keys(cached.entries).length ? ((await this.writeDurable({}, cached)) ?? cached) : cached;
    }
    this.use("runtime cache");
    return this.fromCache();
  }

  /** Adds to the durable copy and returns the result, or null if there isn't one or it can't be reached. */
  private async writeDurable(fresh: Record<string, T>, seed?: Blob<T>): Promise<Blob<T> | null> {
    if (!durableConfigured()) return null;
    try {
      for (let attempt = 0; ; attempt++) {
        // If this read fails we must not write: that would replace everything with just `fresh`.
        const stored = await durableRead<Blob<T>>(this.key);
        const blob = this.combine(stored?.value ?? seed ?? (await this.fromCache()), fresh);
        const version = attempt >= 3 ? "overwrite" : (stored?.etag ?? null);
        if (await durableWrite(this.key, blob, version)) {
          this.use("durable");
          return blob;
        }
      }
    } catch (err) {
      this.use("runtime cache", err);
      return null;
    }
  }

  private use(source: Source, err?: unknown) {
    this.source = source;
    this.problem = err ? `durable store unavailable: ${(err as Error).message}` : undefined;
    if (err) console.warn(`${this.key}: ${this.problem}`);
  }
}

export const artistStore = new FactStore<ArtistFacts>("artists");
export const masterStore = new FactStore<number>("master-years");
export const creditStore = new FactStore<ReleaseCredits>("credits");

// --- fetching single facts from Discogs ---

interface RawArtist {
  id: number;
  name: string;
  realname?: string;
  aliases?: NamedRef[];
  members?: NamedRef[];
  groups?: NamedRef[];
}

export async function fetchArtist(id: number, opts: GetOptions): Promise<ArtistFacts> {
  try {
    const a = await discogsGet<RawArtist>(`/artists/${id}`, opts);
    const members = (a.members ?? []).slice(0, 40).map(({ id, name }) => ({ id, name }));
    const kind = members.length ? "group" : a.realname?.trim() || a.groups?.length ? "person" : "unknown";
    return {
      id: a.id,
      name: a.name,
      kind,
      ...(a.realname?.trim() ? { realname: a.realname.trim() } : {}),
      aliases: (a.aliases ?? []).slice(0, 40).map(({ id, name }) => ({ id, name })),
      members,
    };
  } catch (err) {
    if (err instanceof DiscogsError && err.status === 404) {
      return { id, name: `artist ${id}`, kind: "unknown", aliases: [], members: [] };
    }
    throw err;
  }
}

export async function fetchMasterYear(id: number, opts: GetOptions): Promise<number> {
  try {
    return (await discogsGet<{ year?: number }>(`/masters/${id}`, opts)).year ?? 0;
  } catch (err) {
    if (err instanceof DiscogsError && err.status === 404) return 0;
    throw err;
  }
}

interface RawCredit {
  id: number;
  name: string;
  role: string;
}
interface RawTrack {
  extraartists?: RawCredit[];
  sub_tracks?: RawTrack[];
}
export interface RawReleaseDetail {
  id: number;
  title: string;
  year?: number;
  master_id?: number;
  artists: { id: number; name: string; anv?: string; join?: string }[];
  extraartists?: RawCredit[];
  tracklist?: (RawTrack & { position: string; title: string; duration?: string; type_?: string })[];
  formats?: { name: string; qty: string; descriptions?: string[]; text?: string }[];
  labels?: { name: string; catno: string }[];
  genres?: string[];
  styles?: string[];
  country?: string;
  uri?: string;
}

const COMPOSER = /\b(composed by|composer|music by)\b/i;

export function composersOf(release: RawReleaseDetail): NamedRef[] {
  const out: NamedRef[] = [];
  const add = (credits?: RawCredit[]) => {
    for (const c of credits ?? []) {
      if (COMPOSER.test(c.role) && !out.some((o) => o.id === c.id && o.name === c.name)) {
        out.push({ id: c.id, name: c.name });
      }
    }
  };
  add(release.extraartists);
  const walk = (tracks?: RawTrack[]) => tracks?.forEach((t) => (add(t.extraartists), walk(t.sub_tracks)));
  walk(release.tracklist);
  return out;
}

export async function fetchRelease(id: number, opts: GetOptions): Promise<RawReleaseDetail> {
  return discogsGet<RawReleaseDetail>(`/releases/${id}`, opts);
}
