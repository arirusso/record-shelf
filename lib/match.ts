// Finds records by any credited name, alias, real name, group member or title.

import { dropLeadingThe, sortKey, stripDisambiguation } from "./filing/normalize";
import { creditedLine } from "./filing/shelf";
import type { ArtistFacts, CollectionItem, ShelfEntry } from "./types";

export interface Hit {
  entry: ShelfEntry;
  score: number;
  via?: string;
  /** True when the artist side matched (so the whole filing group is relevant). */
  byArtist?: boolean;
}

const norm = (s: string) => sortKey(dropLeadingThe(stripDisambiguation(s)));
const containsAll = (hay: string, needle: string) => {
  const words = hay.split(" ");
  return needle.split(" ").every((w) => words.includes(w));
};

/** Names the query may use for an item's artists, credited ones first. */
function namesFor(item: CollectionItem, artists: Map<number, ArtistFacts>) {
  const credited: string[] = [];
  const related: { name: string; via: string }[] = [];
  for (const a of item.artists) {
    credited.push(norm(a.name));
    if (a.anv) credited.push(norm(a.anv));
    const f = artists.get(a.id);
    if (!f) continue;
    if (f.realname) related.push({ name: norm(f.realname), via: `${stripDisambiguation(f.name)}'s real name` });
    for (const x of f.aliases) related.push({ name: norm(x.name), via: `alias of ${stripDisambiguation(f.name)}` });
    for (const x of f.members) related.push({ name: norm(x.name), via: `member of ${stripDisambiguation(f.name)}` });
  }
  return { credited, related };
}

function scoreArtist(q: string, entry: ShelfEntry, artists: Map<number, ArtistFacts>): Hit | null {
  const { credited, related } = namesFor(entry.item, artists);
  const filed = [entry.identity.key, norm(entry.identity.display)];
  if (credited.includes(q) || filed.includes(q)) return { entry, score: 100 };
  const rel = related.find((r) => r.name === q);
  if (rel) return { entry, score: 85, via: rel.via };
  if ([...credited, ...filed].some((n) => containsAll(n, q))) return { entry, score: 70 };
  const relPart = related.find((r) => containsAll(r.name, q));
  if (relPart) return { entry, score: 50, via: relPart.via };
  return null;
}

function scoreTitle(q: string, entry: ShelfEntry): number {
  const t = norm(entry.item.title);
  if (t === q) return 90;
  if (containsAll(t, q)) return 60;
  return 0;
}

/** Free-text search: an artist name, alias, member or title. */
export function search(shelf: ShelfEntry[], artists: Map<number, ArtistFacts>, query: string): Hit[] {
  const q = norm(query);
  if (!q) return [];
  const hits: Hit[] = [];
  for (const entry of shelf) {
    const a = scoreArtist(q, entry, artists);
    const t = scoreTitle(q, entry);
    const both = containsAll(`${namesFor(entry.item, artists).credited.join(" ")} ${norm(entry.item.title)}`, q) ? 55 : 0;
    const best = Math.max(a?.score ?? 0, t, both);
    if (best > 0) {
      const byArtist = !!a && a.score === best;
      hits.push({ entry, score: best, via: byArtist ? a.via : undefined, byArtist });
    }
  }
  hits.sort((x, y) => y.score - x.score);
  const top = hits[0]?.score ?? 0;
  return hits.filter((h) => h.score >= top - 10);
}

/** One record from a pile: "Artist - Title", a title, or a Discogs release ID. */
export function resolveOne(shelf: ShelfEntry[], artists: Map<number, ArtistFacts>, text: string) {
  const trimmed = text.trim();
  if (/^\d+$/.test(trimmed)) {
    const id = Number(trimmed);
    const found = shelf.filter((e) => e.item.releaseId === id);
    return { best: found[0], candidates: found.slice(1) };
  }
  const split = trimmed.split(/\s+[-–—]\s+/);
  let scored: { entry: ShelfEntry; score: number }[];
  if (split.length >= 2) {
    const artistQ = norm(split[0]);
    const titleQ = norm(split.slice(1).join(" "));
    scored = shelf.map((entry) => ({
      entry,
      score: (scoreArtist(artistQ, entry, artists)?.score ?? 0) + scoreTitle(titleQ, entry),
    }));
    scored = scored.filter((s) => s.score >= 110); // artist and title must both match
  } else {
    scored = search(shelf, artists, trimmed).map((h) => ({ entry: h.entry, score: h.score }));
  }
  scored.sort((a, b) => b.score - a.score);
  if (!scored.length) return { best: undefined, candidates: [] };
  const top = scored[0].score;
  const tied = scored.filter((s) => s.score === top && s.entry.item.releaseId !== scored[0].entry.item.releaseId);
  return tied.length
    ? { best: undefined, candidates: scored.filter((s) => s.score === top).slice(0, 5).map((s) => s.entry) }
    : { best: scored[0].entry, candidates: [] };
}

// ---- Close matches, for misspelled or misheard names (voice especially: "Four Carnations" for
// "For Carnation"). Compares letter pairs after folding common sound-alikes and plurals.

/** Spoken words that transcription often swaps. Both sides fold to the same token. */
const SOUNDALIKES: Record<string, string> = {
  four: "for", fore: "for", "4": "for",
  two: "to", too: "to", "2": "to",
  eight: "ate", "8": "ate",
  won: "one", "1": "one",
  nite: "night", u: "you", r: "are", n: "and",
};

/** Folded form: normalised, sound-alikes merged, plural "s" dropped, spaces removed. */
export function loose(s: string): string {
  return norm(s)
    .split(" ")
    .map((w) => SOUNDALIKES[w] ?? w)
    .map((w) => (w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w))
    .join("");
}

function pairs(s: string): Map<string, number> {
  const m = new Map<string, number>();
  for (let i = 0; i < s.length - 1; i++) {
    const p = s.slice(i, i + 2);
    m.set(p, (m.get(p) ?? 0) + 1);
  }
  return m;
}

/** Similarity from 0 to 1 (Dice coefficient over letter pairs). */
export function similarity(a: string, b: string): number {
  if (a === b) return 1;
  if (a.length < 2 || b.length < 2) return 0;
  const pa = pairs(a);
  const pb = pairs(b);
  let shared = 0;
  for (const [p, n] of pa) shared += Math.min(n, pb.get(p) ?? 0);
  return (2 * shared) / (a.length - 1 + (b.length - 1));
}

export interface Suggestion {
  /** What to show, and what to search for if it's the one. */
  text: string;
  kind: "artist" | "title" | "record";
  score: number;
  /** A record that carries this name or title. */
  example: ShelfEntry;
}

const SUGGEST_FLOOR = 0.6;

/** The closest artist names, titles and "artist title" pairs to a query that matched nothing. */
export function suggest(shelf: ShelfEntry[], query: string, limit = 5): Suggestion[] {
  const q = loose(query);
  if (q.length < 3) return [];
  const best = new Map<string, Suggestion>();
  const consider = (text: string, kind: Suggestion["kind"], entry: ShelfEntry, scoreOn: string[] = [text]) => {
    const key = loose(text);
    const score = Math.max(...scoreOn.map((x) => similarity(q, loose(x))));
    if (score < SUGGEST_FLOOR) return;
    const cur = best.get(key);
    // Same text as artist and as title (self-titled records): keep the artist.
    if (!cur || score > cur.score || (score === cur.score && kind === "artist" && cur.kind !== "artist")) {
      best.set(key, { text, kind, score, example: entry });
    }
  };
  for (const entry of shelf) {
    for (const a of entry.item.artists) {
      consider(stripDisambiguation(a.name), "artist", entry);
      if (a.anv) consider(stripDisambiguation(a.anv), "artist", entry);
    }
    // Filing names too, and a person's surname on its own ("Coltrain" → Coltrane, John).
    const filed = entry.identity.display;
    const comma = filed.indexOf(", ");
    consider(filed, "artist", entry, comma > 0 ? [filed, filed.slice(0, comma), `${filed.slice(comma + 2)} ${filed.slice(0, comma)}`] : [filed]);
    consider(entry.item.title, "title", entry);
    consider(`${creditedLine(entry.item)} – ${entry.item.title}`, "record", entry);
  }
  return [...best.values()].sort((a, b) => b.score - a.score).slice(0, limit);
}

/** A suggestion strong and clear enough to answer with directly, naming the assumption. */
export function confidentSuggestion(suggestions: Suggestion[]): Suggestion | undefined {
  const [top] = suggestions;
  if (!top) return undefined;
  // Runner-up: the best suggestion that isn't the same artist or record as the top one.
  const rival = suggestions.find(
    (s) => s !== top && s.example.identity.key !== top.example.identity.key && loose(s.text) !== loose(top.text),
  );
  const gap = top.score - (rival?.score ?? 0);
  // Very close and ahead, or fairly close with nothing else anywhere near ("Gosup" → Gosub).
  return (top.score >= 0.85 && gap >= 0.1) || (top.score >= 0.7 && gap >= 0.25) ? top : undefined;
}

/** The text to search for, for a suggestion. */
export const searchTextFor = (s: Suggestion) => (s.kind === "record" ? s.text.replace(/\s+[–-]\s+/, " ") : s.text);
