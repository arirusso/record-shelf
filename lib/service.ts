// Glue between the cache, Discogs and the pure filing rules.

import { waitUntil } from "@vercel/functions";
import exceptionsJson from "../data/exceptions.json";
import shelfJson from "../data/shelf.json";
import { OutOfTime, rateLimitRemaining } from "./discogs/client";
import { isVariousName } from "./filing/normalize";
import { buildShelf, isVinyl } from "./filing/shelf";
import { getCollection, type CollectionSnapshot } from "./store/collection";
import { cacheGet, cacheSet } from "./store/cache";
import { healthOf, type Health } from "./store/health";
import {
  artistStore,
  composersOf,
  creditStore,
  fetchArtist,
  fetchMasterYear,
  fetchRelease,
  masterStore,
} from "./store/facts";
import type { ArtistFacts, CollectionItem, Exceptions, FilingInput, ReleaseCredits, Section, ShelfEntry } from "./types";

export const exceptions = exceptionsJson as Exceptions;
const shelfConfig = shelfJson as {
  orderedRuns?: Section[];
  row2StartReleaseId: number | null;
  separateFolder: string | null;
  separateLabel: string;
};
/** Runs the tools give places for. Records in other runs are found, but not placed. */
export const orderedRuns = new Set<Section>(shelfConfig.orderedRuns ?? ["main", "sevens", "separate"]);
export const row2StartReleaseId = shelfConfig.row2StartReleaseId;
export const separateLabel = shelfConfig.separateLabel || "separate section";

/** The configured separate folder's Discogs ID, or null (with a note) if it isn't set or doesn't exist. */
export function separateFolder(snapshot: CollectionSnapshot): { id: number | null; note?: string } {
  const name = shelfConfig.separateFolder;
  if (!name) return { id: null };
  const folder = snapshot.folders?.find((f) => f.name.trim().toLowerCase() === name.trim().toLowerCase());
  return folder
    ? { id: folder.id }
    : { id: null, note: `no Discogs folder named "${name}"; ${separateLabel} records are in the main and 7" runs` };
}

export interface State {
  snapshot: CollectionSnapshot;
  artists: Map<number, ArtistFacts>;
  masterYears: Map<number, number>;
  credits: Map<number, ReleaseCredits>;
  notes: string[];
}

export async function loadState(deadline: number): Promise<State> {
  const [{ snapshot, note }, artists, masterYears, credits] = await Promise.all([
    getCollection(deadline),
    artistStore.load(),
    masterStore.load(),
    creditStore.load(),
  ]);
  const folderNote = separateFolder(snapshot).note;
  return { snapshot, artists, masterYears, credits, notes: [note, folderNote].filter((n): n is string => !!n) };
}

export function shelfOf(state: State): ShelfEntry[] {
  const input: FilingInput = {
    items: state.snapshot.items,
    artists: state.artists,
    masterYears: state.masterYears,
    credits: state.credits,
    exceptions,
    row2StartReleaseId,
    separateFolderId: separateFolder(state.snapshot).id,
  };
  return buildShelf(input);
}

/** What is still missing from the cache, for the given records (default: all vinyl). */
export function missing(state: State, items: CollectionItem[] = state.snapshot.items.filter(isVinyl)) {
  const artistIds = new Set<number>();
  const masterIds = new Set<number>();
  const releaseIds = new Set<number>();
  for (const it of items) {
    for (const a of it.artists) if (!isVariousName(a.name) && !state.artists.has(a.id)) artistIds.add(a.id);
    if (it.masterId && !state.masterYears.has(it.masterId)) masterIds.add(it.masterId);
    if (it.genres.includes("Classical") && !state.credits.has(it.releaseId)) releaseIds.add(it.releaseId);
  }
  // Exceptions that point at another artist need that artist's facts too.
  for (const ex of Object.values(exceptions.artists)) {
    if (ex.fileWith !== undefined && !state.artists.has(ex.fileWith)) artistIds.add(ex.fileWith);
  }
  return { artistIds: [...artistIds], masterIds: [...masterIds], releaseIds: [...releaseIds] };
}

export function health(state: State): Health {
  const needed = missing({ ...state, artists: new Map(), masterYears: new Map(), credits: new Map() });
  const want = missing(state);
  const kind = (store: { status(): ReturnType<typeof artistStore.status> }, ids: "artistIds" | "masterIds" | "releaseIds") => {
    const { startedEmptyAt, source, problem } = store.status();
    return { needed: needed[ids].length, missing: want[ids].length, startedEmptyAt, source, problem };
  };
  return healthOf({
    artists: kind(artistStore, "artistIds"),
    originalYears: kind(masterStore, "masterIds"),
    classicalCredits: kind(creditStore, "releaseIds"),
  });
}

interface FillResult {
  artists: number;
  masters: number;
  credits: number;
  failed: number;
  outOfTime: boolean;
}

/** Lookups that may fail in a row before the fill gives up: one bad record shouldn't stop it, an outage should. */
const MAX_FAILURES_IN_A_ROW = 5;

/** Fetches missing facts until done or out of time, saving as it goes. Mutates state. */
export async function fill(
  state: State,
  want: ReturnType<typeof missing>,
  opts: { deadline: number; reserve: number; saveEvery: number },
): Promise<FillResult> {
  const result: FillResult = { artists: 0, masters: 0, credits: 0, failed: 0, outOfTime: false };
  const pending = {
    artists: new Map<number, ArtistFacts>(),
    masters: new Map<number, number>(),
    credits: new Map<number, ReleaseCredits>(),
  };
  const save = async () => {
    await Promise.all([
      artistStore.merge(pending.artists),
      masterStore.merge(pending.masters),
      creditStore.merge(pending.credits),
    ]);
    pending.artists.clear();
    pending.masters.clear();
    pending.credits.clear();
  };
  let unsaved = 0;
  let failedInARow = 0;
  const step = async (work: () => Promise<void>) => {
    if (Date.now() > opts.deadline) throw new OutOfTime("deadline");
    try {
      await work();
    } catch (err) {
      if (err instanceof OutOfTime || ++failedInARow >= MAX_FAILURES_IN_A_ROW) throw err;
      result.failed++;
      console.warn("lookup failed, skipped for now:", (err as Error).message);
      return;
    }
    failedInARow = 0;
    if (++unsaved >= opts.saveEvery) {
      unsaved = 0;
      await save();
    }
  };

  try {
    for (const id of want.artistIds) {
      await step(async () => {
        const facts = await fetchArtist(id, opts);
        state.artists.set(id, facts);
        pending.artists.set(id, facts);
        result.artists++;
      });
    }
    for (const id of want.releaseIds) {
      await step(async () => {
        const credits = { composers: composersOf(await fetchRelease(id, opts)) };
        state.credits.set(id, credits);
        pending.credits.set(id, credits);
        result.credits++;
      });
    }
    for (const id of want.masterIds) {
      await step(async () => {
        const year = await fetchMasterYear(id, opts);
        state.masterYears.set(id, year);
        pending.masters.set(id, year);
        result.masters++;
      });
    }
  } catch (err) {
    if (!(err instanceof OutOfTime)) {
      await save();
      throw err;
    }
    result.outOfTime = true;
  }
  await save();
  return result;
}

/**
 * Makes the answer about these records exact: their artists, composer credits, and the
 * original years of every record in their filing groups and the groups either side.
 */
export async function settle(state: State, focus: CollectionItem[], deadline: number): Promise<ShelfEntry[]> {
  await fill(state, { ...missing(state, focus), masterIds: [] }, { deadline, reserve: 2, saveEvery: 50 });
  let shelf = shelfOf(state);

  const focusSet = new Set(focus);
  const keys = new Set<string>();
  for (const e of shelf) {
    if (!focusSet.has(e.item)) continue;
    const run = shelf.filter((x) => x.section === e.section);
    const first = run.findIndex((x) => x.identity.key === e.identity.key);
    let last = first;
    while (last + 1 < run.length && run[last + 1].identity.key === e.identity.key) last++;
    keys.add(`${e.section}|${e.identity.key}`);
    if (first > 0) keys.add(`${e.section}|${run[first - 1].identity.key}`);
    if (last + 1 < run.length) keys.add(`${e.section}|${run[last + 1].identity.key}`);
  }
  const groupItems = shelf.filter((e) => keys.has(`${e.section}|${e.identity.key}`)).map((e) => e.item);
  const years = missing(state, groupItems).masterIds;
  if (years.length) {
    await fill(state, { artistIds: [], releaseIds: [], masterIds: years }, { deadline, reserve: 2, saveEvery: 50 });
    shelf = shelfOf(state);
  }
  return shelf;
}

// --- background warm-up ---

const LOCK = "warm-lock";
let warmingHere = false;
export const warmStats = { runs: 0, artists: 0, masters: 0, credits: 0, failed: 0, lastRunAt: "" };

/** Keeps filling the cache after the answer has been sent, for a few minutes. */
export function warmInBackground(state: State): boolean {
  const want = missing(state);
  if (!want.artistIds.length && !want.masterIds.length && !want.releaseIds.length) return false;
  if (warmingHere) return true;
  warmingHere = true;
  const work = (async () => {
    let more = false;
    let locked = false;
    try {
      const lock = await cacheGet<{ until: number }>(LOCK, 5_000);
      if (lock && lock.until > Date.now()) return;
      const seconds = Number(process.env.WARM_SECONDS || 200); // leaves room to save and hand over before the 300 s cap
      const deadline = Date.now() + seconds * 1000;
      await cacheSet(LOCK, { until: deadline }, seconds + 60, 5_000);
      locked = true;
      const r = await fill(state, want, { deadline, reserve: 15, saveEvery: 25 });
      warmStats.runs++;
      warmStats.artists += r.artists;
      warmStats.masters += r.masters;
      warmStats.credits += r.credits;
      warmStats.failed += r.failed;
      warmStats.lastRunAt = new Date().toISOString();
      more = r.outOfTime;
    } catch (err) {
      console.error("warm-up failed:", err);
    } finally {
      if (locked) await cacheSet(LOCK, { until: 0 }, 300, 5_000);
      warmingHere = false;
    }
    // After clearing the flag: the next run may land on this same instance.
    if (more) await startNextRun();
  })();
  waitUntil(work);
  return true;
}

/** On Vercel, hands the rest of the warm-up to a fresh invocation (each is capped at 300 s). */
async function startNextRun() {
  const host = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  const secret = process.env.MCP_SECRET;
  if (!host || !secret) return;
  try {
    await fetch(`https://${host}/mcp/${secret}/warm`, { method: "POST", signal: AbortSignal.timeout(30_000) });
  } catch (err) {
    console.warn("couldn't start the next warm-up run:", (err as Error).message);
  }
}

export { rateLimitRemaining };
