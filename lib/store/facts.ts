// Slow-moving Discogs facts, each kind kept as one cache entry (one read per request, and
// read on every request, so it stays the most recently used thing Vercel would evict).

import type { ArtistFacts, NamedRef, ReleaseCredits } from "../types";
import { DiscogsError, discogsGet, type GetOptions } from "../discogs/client";
import { cacheGet, cacheSet, DAY, forgetLocal } from "./cache";

interface Blob<T> {
  entries: Record<string, T>;
}
interface Meta {
  counts: Record<string, number>;
  evictions: { at: string; what: string; had: number; found: number }[];
}

class FactStore<T> {
  constructor(private key: string, private ttlDays: number) {}

  async load(): Promise<Map<number, T>> {
    const blob = await cacheGet<Blob<T>>(this.key, 60_000);
    const map = new Map<number, T>();
    for (const [id, v] of Object.entries(blob?.entries ?? {})) map.set(Number(id), v);
    await noteEvictions(this.key, map.size);
    return map;
  }

  /** Re-reads the shared copy before writing so two instances don't drop each other's work. */
  async merge(found: Map<number, T>) {
    if (found.size === 0) return;
    forgetLocal(this.key);
    const current = (await cacheGet<Blob<T>>(this.key, 60_000)) ?? { entries: {} };
    const entries = { ...current.entries };
    for (const [id, v] of found) entries[String(id)] = v;
    await cacheSet(this.key, { entries }, this.ttlDays * DAY, 60_000);
    await setCount(this.key, Object.keys(entries).length);
  }
}

export const artistStore = new FactStore<ArtistFacts>("artists", 90);
export const masterStore = new FactStore<number>("master-years", 365);
export const creditStore = new FactStore<ReleaseCredits>("credits", 365);

// Eviction detection: remember how many entries each store had; if a later read finds far
// fewer, Vercel dropped them. shelf_status reports it.
const META = "meta";
async function readMeta(): Promise<Meta> {
  return (await cacheGet<Meta>(META, 60_000)) ?? { counts: {}, evictions: [] };
}
async function setCount(what: string, n: number) {
  const meta = await readMeta();
  if (meta.counts[what] === n) return;
  await cacheSet(META, { ...meta, counts: { ...meta.counts, [what]: n } }, 365 * DAY, 60_000);
}
async function noteEvictions(what: string, found: number) {
  const meta = await readMeta();
  const had = meta.counts[what] ?? 0;
  if (had > 10 && found < had * 0.9) {
    const evictions = [...meta.evictions, { at: new Date().toISOString(), what, had, found }].slice(-10);
    await cacheSet(META, { counts: { ...meta.counts, [what]: found }, evictions }, 365 * DAY, 60_000);
  }
}
export async function evictionLog() {
  return (await readMeta()).evictions;
}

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
