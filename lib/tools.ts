// The MCP tools. All read-only. Answers say "provisional" when Discogs facts are still loading.

import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { callsThisInstance } from "./discogs/client";
import { creditedLine, neighbours } from "./filing/shelf";
import { confidentSuggestion, resolveOne, search, searchTextFor, suggest, type Suggestion } from "./match";
import {
  exceptions,
  health,
  loadState,
  missing,
  rateLimitRemaining,
  row2StartReleaseId,
  settle,
  orderedRuns,
  separateFolder,
  separateLabel,
  shelfOf,
  warmInBackground,
  warmStats,
  type State,
} from "./service";
import { composersOf, fetchRelease } from "./store/facts";
import { SECTION_ORDER, type ShelfEntry } from "./types";

const ANSWER_BUDGET_MS = 25_000;

const runName = (e: ShelfEntry) =>
  e.section === "main" ? 'main run (LPs, 10", 12")' : e.section === "sevens" ? '7" run' : `${separateLabel} section`;
export const label = (e?: ShelfEntry) =>
  e ? `${e.credited} – ${e.item.title}${e.year < 9999 ? ` (${e.year})` : ""}` : null;
/** A neighbour, marked when its own place isn't final yet. */
const near = (e?: ShelfEntry) => (e ? `${label(e)}${e.provisional.length ? " (place not final yet)" : ""}` : null);

const isPlaced = (e: ShelfEntry) => orderedRuns.has(e.section);
const NOT_PLACED = "this run isn't in shelf order yet: shelve it by hand";

function describe(e: ShelfEntry, skip?: Set<ShelfEntry>, shelf?: ShelfEntry[]) {
  if (!isPlaced(e)) return { record: label(e), releaseId: e.item.releaseId, run: runName(e), place: NOT_PLACED };
  const n = shelf ? neighbours(shelf, e, skip) : undefined;
  return {
    record: label(e),
    releaseId: e.item.releaseId,
    filesUnder: e.identity.display,
    why: e.identity.rule,
    run: runName(e),
    ...(e.row ? { row: e.row } : {}),
    ...(n ? { after: near(n.before) ?? "(start of run)", before: near(n.after) ?? "(end of run)" } : {}),
    ...(e.provisional.length ? { provisional: e.provisional } : {}),
    ...(e.review.length ? { review: e.review } : {}),
  };
}

const text = (value: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(value) }] });

function footer(state: State, warming: boolean) {
  const want = missing(state);
  const pending = want.artistIds.length + want.masterIds.length + want.releaseIds.length;
  return {
    ...(state.notes.length ? { notes: state.notes } : {}),
    ...(pending
      ? {
          stillLoading:
            `${pending} Discogs lookups pending${warming ? ", filling in the background" : ""}. ` +
            (want.artistIds.length
              ? `${want.artistIds.length} of them are artists, so records marked provisional may be under the wrong letter. `
              : "This only affects exact places (marked provisional). ") +
            "Every record can already be found.",
        }
      : {}),
  };
}

export function registerTools(server: McpServer) {
  server.registerTool(
    "locate",
    {
      title: "Where is it on the shelf?",
      description:
        "Find where records file on the shelf. Matches any credited artist name, alias, real name, group member, " +
        "filing name or title (e.g. 'Cybotron', 'Juan Atkins', 'Mystic Voyage'). Returns, per filing name, the " +
        "records with the record before and after each one, the rule that put it there, and a row estimate.",
      inputSchema: z.object({ query: z.string().min(1).describe("Artist, alias, member or title") }),
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async ({ query }) => {
      const deadline = Date.now() + ANSWER_BUDGET_MS;
      const state = await loadState(deadline);
      // Nothing matched: try the closest name, if one is clearly it (misheard or misspelled).
      const find = (sh: ShelfEntry[]) => {
        const direct = search(sh, state.artists, query);
        if (direct.length) return { hits: direct, suggestions: [] as Suggestion[], assumed: undefined };
        const suggestions = suggest(sh, query);
        const assumed = confidentSuggestion(suggestions);
        return { hits: assumed ? search(sh, state.artists, searchTextFor(assumed)) : [], suggestions, assumed };
      };
      let found = find(shelfOf(state));
      const shelf = await settle(state, found.hits.slice(0, 30).map((h) => h.entry.item), deadline);
      found = find(shelf);
      const { hits, suggestions, assumed } = found;
      const warming = warmInBackground(state);

      const groups = new Map<string, typeof hits>();
      for (const h of hits.slice(0, 40)) {
        const k = `${h.entry.section}|${h.entry.identity.key}`;
        groups.set(k, [...(groups.get(k) ?? []), h]);
      }
      return text({
        query,
        ...(assumed
          ? { assumedYouMeant: `${assumed.text} (nothing matched "${query}" exactly; this is the closest)` }
          : {}),
        found: hits.length,
        ...(!hits.length
          ? {
              nothingMatched:
                "Every record in the collection is already searchable, so this isn't about loading. " +
                (suggestions.length
                  ? "The name may be misspelled or misheard: offer didYouMean."
                  : "It may not be in the Discogs collection as vinyl, or the name is too far off to guess."),
              ...(suggestions.length
                ? { didYouMean: suggestions.map((x) => (x.kind === "record" ? x.text : `${x.text} (e.g. ${label(x.example)})`)) }
                : {}),
            }
          : {}),
        groups: [...groups.values()].map((g) => {
          const all = shelf.filter((e) => e.section === g[0].entry.section && e.identity.key === g[0].entry.identity.key);
          const span = neighbours(shelf, all[0], new Set(all));
          const placed = isPlaced(g[0].entry);
          // Asked by artist: list everything under that name. Asked by title: just the matches.
          const listed = g.some((h) => h.byArtist) ? all : g.map((h) => h.entry);
          return {
            ...(placed ? { filesUnder: g[0].entry.identity.display } : {}),
            run: runName(g[0].entry),
            recordsUnderThisName: all.length,
            ...(placed
              ? {
                  wholeGroupSitsAfter: near(span.before) ?? "(start of run)",
                  wholeGroupSitsBefore: near(span.after) ?? "(end of run)",
                }
              : { place: NOT_PLACED }),
            matches: listed.map((e) => {
              const hit = g.find((h) => h.entry === e);
              return {
                // A long list is already in shelf order, so it goes without neighbours to stay short.
                ...describe(e, undefined, listed.length <= 12 ? shelf : undefined),
                ...(hit?.via ? { matchedVia: hit.via } : {}),
              };
            }),
          };
        }),
        ...footer(state, warming),
      });
    },
  );

  server.registerTool(
    "shelve",
    {
      title: "Put a pile in shelf order",
      description:
        "Cleanup and inbox mode. Give the records in a pile (each as 'Artist - Title', a title, or a Discogs release ID). " +
        "Returns them in shelf order with the records already on the shelf on either side of each (other pile records " +
        "are skipped, so the neighbours are what the collector will actually see). Unmatched or ambiguous lines come back with candidates.",
      inputSchema: z.object({
        items: z.array(z.string().min(1)).min(1).max(150).describe("One record per entry"),
      }),
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async ({ items }) => {
      const deadline = Date.now() + ANSWER_BUDGET_MS;
      const state = await loadState(deadline);
      // Misheard or misspelled lines resolve to the closest record when one is clearly it.
      const resolve = (shelf: ShelfEntry[]) =>
        items.map((t) => {
          const direct = resolveOne(shelf, state.artists, t);
          if (direct.best || direct.candidates.length) return { text: t, ...direct };
          const assumed = confidentSuggestion(suggest(shelf, t));
          if (!assumed) return { text: t, ...direct };
          const via = resolveOne(shelf, state.artists, searchTextFor(assumed));
          return via.best ? { text: t, ...via, assumed: assumed.text } : { text: t, ...direct };
        });
      const first = resolve(shelfOf(state));
      const shelf = await settle(state, first.flatMap((r) => (r.best ? [r.best.item] : [])), deadline);
      const resolved = resolve(shelf);
      const warming = warmInBackground(state);

      const found = resolved.flatMap((r) => (r.best ? [r.best] : []));
      const pile = new Set(found.filter(isPlaced));
      const unplaced = found.filter((e) => !isPlaced(e));
      const ordered = [...pile].sort((a, b) =>
        a.section !== b.section
          ? SECTION_ORDER.indexOf(a.section) - SECTION_ORDER.indexOf(b.section)
          : a.position - b.position,
      );
      return text({
        inShelfOrder: ordered.map((e, i) => {
          const r = resolved.find((x) => x.best === e && "assumed" in x);
          return {
            step: i + 1,
            ...describe(e, pile, shelf),
            ...(r ? { assumedYouMeant: `"${r.text}" read as ${label(e)}` } : {}),
          };
        }),
        ...(unplaced.length ? { notInShelfOrderYet: unplaced.map((e) => describe(e)) } : {}),
        notFound: resolved
          .filter((r) => !r.best)
          .map((r) => ({
            text: r.text,
            ...(r.candidates.length
              ? { didYouMean: r.candidates.map((c) => `${label(c)} [release ${c.item.releaseId}]`) }
              : (() => {
                  const close = [...new Map(suggest(shelf, r.text, 6).map((x) => [x.example.item.releaseId, x.example])).values()].slice(0, 3);
                  return close.length
                    ? { didYouMean: close.map((x) => `${label(x)} [release ${x.item.releaseId}]`) }
                    : { hint: "not in the Discogs collection as vinyl; add it on Discogs first, or check the spelling" };
                })()),
          })),
        ...footer(state, warming),
      });
    },
  );

  server.registerTool(
    "get_collection",
    {
      title: "List the shelf in order",
      description:
        "Lists vinyl in shelf order, one line per record: position, filing name, record, release ID. Filter by run " +
        "and by filing name prefix (e.g. 'C' or 'Coltrane'). Paged with offset/limit.",
      inputSchema: z.object({
        run: z
          .enum(["main", "sevens", "separate"])
          .default("main")
          .describe(`main = LPs, 10", 12"; sevens = 7" run; separate = the ${separateLabel} section`),
        startsWith: z.string().optional().describe("Filing-name prefix, e.g. 'C' or 'Coltrane'"),
        offset: z.number().int().min(0).default(0),
        limit: z.number().int().min(1).max(300).default(100),
      }),
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async ({ run, startsWith, offset, limit }) => {
      const state = await loadState(Date.now() + ANSWER_BUDGET_MS);
      const shelf = shelfOf(state);
      const warming = warmInBackground(state);
      if (!orderedRuns.has(run)) return text({ run, note: NOT_PLACED, ...footer(state, warming) });
      const prefix = startsWith ? startsWith.toLowerCase().normalize("NFKD").replace(/\p{M}/gu, "") : "";
      const rows = shelf.filter((e) => e.section === run && e.identity.key.startsWith(prefix));
      return text({
        run,
        total: rows.length,
        offset,
        lines: rows.slice(offset, offset + limit).map(
          (e) =>
            `${e.position + 1}. [${e.identity.display}] ${label(e)} #${e.item.releaseId}` +
            `${e.row ? ` row ${e.row}` : ""}${e.provisional.length ? " (provisional)" : ""}`,
        ),
        ...footer(state, warming),
      });
    },
  );

  server.registerTool(
    "get_release",
    {
      title: "Release details",
      description:
        "Discogs details for one release (title, artists, credits, formats, labels, tracklist), plus where the collector's copy " +
        "files and why, if it's in the collection.",
      inputSchema: z.object({ releaseId: z.number().int().positive() }),
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async ({ releaseId }) => {
      const deadline = Date.now() + ANSWER_BUDGET_MS;
      const [release, state] = await Promise.all([fetchRelease(releaseId, { deadline }), loadState(deadline)]);
      const mine = state.snapshot.items.filter((i) => i.releaseId === releaseId);
      const shelf = mine.length ? await settle(state, mine, deadline) : [];
      const entries = shelf.filter((e) => e.item.releaseId === releaseId);
      return text({
        releaseId,
        title: release.title,
        artists: creditedLine({ artists: release.artists } as never),
        year: release.year,
        masterId: release.master_id,
        country: release.country,
        formats: release.formats?.map((f) => [f.qty, f.name, ...(f.descriptions ?? []), f.text].filter(Boolean).join(" ")),
        labels: release.labels?.map((l) => `${l.name} ${l.catno}`),
        genres: release.genres,
        styles: release.styles,
        composers: composersOf(release).map((c) => c.name),
        tracklist: release.tracklist?.filter((t) => t.type_ !== "heading").map((t) => `${t.position} ${t.title}`),
        url: release.uri,
        inCollection: entries.length > 0,
        onShelf: entries.map((e) => describe(e, undefined, shelf)),
      });
    },
  );

  server.registerTool(
    "shelf_status",
    {
      title: "Cache and review status",
      description:
        "How complete the Discogs data is, whether it was lost or is at risk (cache.state, cache.warnings), and the filing decisions worth the collector's " +
        "review (auto-detected aliases, possible stage names, unknown person/group, classical without composer). " +
        "Set warm=true to start filling the cache in the background (first-time setup takes ~15 minutes).",
      inputSchema: z.object({
        warm: z.boolean().default(false),
        reviewLimit: z.number().int().min(0).max(200).default(40),
      }),
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async ({ warm, reviewLimit }) => {
      const state = await loadState(Date.now() + ANSWER_BUDGET_MS);
      const shelf = shelfOf(state);
      const want = missing(state);
      const warming = warm || want.artistIds.length + want.masterIds.length + want.releaseIds.length > 0
        ? warmInBackground(state)
        : false;

      const review = new Map<string, { filesUnder: string; records: number; example: string }>();
      for (const e of shelf.filter(isPlaced)) {
        for (const r of e.review) {
          const cur = review.get(r) ?? { filesUnder: e.identity.display, records: 0, example: label(e)! };
          cur.records++;
          review.set(r, cur);
        }
      }
      const pending = want.artistIds.length + want.masterIds.length + want.releaseIds.length;
      return text({
        collection: {
          items: state.snapshot.count,
          vinyl: shelf.length,
          mainRun: shelf.filter((e) => e.section === "main").length,
          sevenInchRun: shelf.filter((e) => e.section === "sevens").length,
          separateSection: separateFolder(state.snapshot).id
            ? { label: separateLabel, records: shelf.filter((e) => e.section === "separate").length }
            : "not configured",
          inShelfOrder: [...orderedRuns],
          checkedAgainstDiscogs: state.snapshot.fetchedAt,
        },
        cache: {
          ...health(state),
          artistsKnown: state.artists.size,
          originalYearsKnown: state.masterYears.size,
          classicalCreditsKnown: state.credits.size,
          stillToFetch: { artists: want.artistIds.length, originalYears: want.masterIds.length, classicalCredits: want.releaseIds.length },
          estimatedMinutesToComplete: Math.ceil(pending / 50),
          backgroundFill: warming ? "running" : pending ? "not running" : "complete",
          provisionalRecords: shelf.filter((e) => isPlaced(e) && e.provisional.length).length,
          thisInstance: { ...warmStats, discogsCalls: callsThisInstance, rateLimitRemaining: rateLimitRemaining() },
        },
        rowEstimate: row2StartReleaseId ? { row2StartsWith: row2StartReleaseId } : "not configured",
        exceptionsOnFile: Object.keys(exceptions.artists).length + Object.keys(exceptions.releases).length,
        reviewTotal: review.size,
        review: [...review.entries()].slice(0, reviewLimit).map(([why, v]) => ({ why, ...v })),
        ...footer(state, warming),
      });
    },
  );
}
