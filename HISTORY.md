# History

Decisions that shaped the project, newest last. Individual filing calls are recorded with their
reasons in `data/exceptions.json`; the rules themselves are in `rules.md`.

## 2026-12-08: design

- **Discogs is the source of truth.** No database and no stored positions: the order is
  recomputed from the collection and the rules on every request, so a big influx of records just
  produces a new order.
- **The ordering logic lives in the server**, not in the skill, so every client gets the same
  answer. Tools: `locate`, `shelve`, `get_collection`, `get_release`, `shelf_status`.
- **Read-only, GET-only Discogs client.** A Discogs personal token has full account access,
  selling included, so the server never sends anything but GET.
- **The endpoint is protected by a secret path segment** (`/mcp/<secret>`); a wrong secret gets a
  plain 404.
- **Caching:** Vercel Runtime Cache behind an in-memory layer. The collection is checked with one
  cheap call (item count and newest "date added") and re-downloaded only when it changed. Artist
  facts are never re-checked: they rarely change, and Discogs stays authoritative.
- **Formats:** 12" singles and EPs, 10"s and LPs with a bonus 7" share the main run. Only pure 7"s
  (including 7" boxes) form the separate 7" run.
- **"Owns the most of"** (for collaborations) counts vinyl only.

## 2026-12-09: filing rules from the first full run

- **Solo projects** file under the person's surname only when the collection has records under
  two or more of their names (Model 500 + Triple XXX → Atkins). With one name, the project files
  as written (Grouper at G, Aphex Twin at A), until a second name arrives.
- **Real performers aren't moved to their legal names.** An alias that shares no words with the
  performing name no longer pulls it to a real name (Bowie stays under Bowie).
- **Stage names that look like first name + surname** file by the last word (Iggy Pop at P, Billy
  Idol at I, Jah Wobble at W, Tom Verlaine at V).
- **Names starting with a title:** title + real surname files by surname (King Sunny Adé at A);
  title + made-up word files as written (Captain Beefheart at C, Duke Bootee at D).
- **Person-or-group questions** that Discogs leaves open were settled one by one and recorded as
  `kind` exceptions; ensemble words (orchestra, band, gamelan, …) count as groups automatically.
- **The review list** only flags decisions that change where a record files; it went from 123
  items to none.
- **No personal names in the repo.** Docs say "the collector" (the skill says "the user"); the
  Discogs username comes only from `DISCOGS_USERNAME`.

## 2026-12-09: sections and launch scope

- **Friends & self section:** records given by friends plus the collector's own releases, all
  formats, shelved apart. Defined by a Discogs collection folder, so moving a record in or out
  happens on Discogs. The change check also compares folder counts, since a move changes neither
  the item count nor the newest date. These records don't count toward "owns the most of".
  Records by friends that were bought stay in the main runs.
- **Launch scope:** only the main run is placed by the tools (`orderedRuns: ["main"]`). The 7" run
  and the friends & self section are found and named, but shelved by hand for now.
- **Row estimate** waits until the main run has been physically re-ordered.

## 2026-12-13: facts move to durable storage

- **What happened:** three days after the first fill, the Runtime Cache was empty, with no deploy,
  key change or expiry in between. Vercel documents that cache as evictable at any time. The log
  meant to record evictions lived in the same cache, so it was lost too and the status looked clean.
- **Change:** artist facts, original years and composer credits are kept in a private Vercel Blob
  store. The Runtime Cache is now only the fallback, and still holds the collection snapshot, which
  takes about 10 calls to rebuild. Shelf positions are still never stored.
- **Status:** `shelf_status` reports `complete`, `filling` or `cold` from what the collection needs,
  not from a log that can disappear.
- **Warm-up:** one failed Discogs lookup no longer stops a run.

## 2026-12-14: decisions from the physical re-order

- **The main run is in order on the shelves.** Row 2 starts with Kashif, so the tools now say which
  row a record is on. The friends & self section is live, defined by its Discogs folder.
- **Side projects and aliases** that belong with a main name were sent there one by one (Gescom with
  Autechre, Richard Wahnfried with Klaus Schulze, and so on). They're exceptions, not a rule: groups
  still keep their own name by default.
- **Various sorts like a list of names:** no leading article, and the Latin-script half of a
  parallel title. Within an artist, titles only break ties inside a year, so they stay as written.
- **No year on Discogs:** the recording year is set by hand, and steps aside if Discogs gets a year.
- **Non-music records** stay in the main alphabet.

## 2026-12-30: friends & self records rejoin the main collection

- **No more friends & self section.** Gifts from friends and the collector's own releases on 12" or
  10" (single, EP or LP) now file in the main run by the same rules as everything else, replacing the
  2026-12-09 decision to shelve them apart. `separateFolder` is `null`; the Discogs folder stays, but
  no longer affects the order.
- **7"s and other media stay outside.** The tools report a gifted 7" as part of the 7" run, which
  they don't place yet, and still ignore CDs.
- **They count toward "owns the most of"** again, like any other vinyl.
- **The separate-section option stays in the code** for collections that want one.
