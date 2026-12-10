// Finds records by any credited name, alias, real name, group member or title.

import { dropLeadingThe, sortKey, stripDisambiguation } from "./filing/normalize";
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
