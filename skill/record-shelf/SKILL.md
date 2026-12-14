---
name: record-shelf
description: The user's vinyl shelf, in "smart order" computed from Discogs. Use when the user asks where a record or artist is on the shelf ("where is Cybotron?"), wants a pile of records put back in order (cleanup after friends pulled records, or shelving new arrivals from the inbox, including from a photo), asks how something is filed or why, or wants to change a filing rule or add an exception. Needs the record-shelf connector (tools locate, shelve, get_collection, get_release, shelf_status).
---

# Record shelf

The user's records are in shelf order computed by the record-shelf server from the Discogs collection
plus the rules in `rules.md` of the record-shelf repo. Discogs is
the source of truth; no positions are stored. **Never sort records yourself**: always ask the
server, which applies the rules deterministically.

This is mostly used on a phone, standing at the shelf. Keep answers short and physical:
which run, which row, between which two records. No tables on the phone unless asked.

## The shelf

- **Main run**: LPs, 10"s, 12"s, and LPs with a bonus 7". Two long rows.
- **7" run**: 7"s and 7" boxes, separate.
- **Friends & self section** (if set up; `shelf_status` says): records friends gave the user, plus
  the user's own releases, all formats together, shelved apart. A record is in it when it's in the
  section's Discogs folder. Records by friends that the user bought stay in the main or 7" run.
- Alphabetical by filing name; within a name, by original year, then title.
- **For now only the main run is in shelf order.** For a 7" or a friends & self record the tools
  say which run it's in, without neighbours: tell the user to shelve it by hand. `shelf_status`
  lists the runs that are in order (`inShelfOrder`).
- Various / Unknown Artist / No Artist file together at V, by title, ignoring a leading The/A/An. For
  a title like "セガ… = Sega Game Music", the Latin-script part counts.

## Tools

- `locate(query)`: any credited name, alias, real name, group member, or title. Returns each
  filing name that matched, with the records either side of the whole group and of each record.
- `shelve(items)`: a pile, each as "Artist - Title" (or a title, or a Discogs release ID).
  Returns them in shelf order with the records *still on the shelf* either side of each.
- `get_collection(run, startsWith, offset, limit)`: the shelf in order, paged.
- `get_release(releaseId)`: Discogs details plus where the user's copy files and why.
- `shelf_status(warm)`: how complete the stored Discogs data is, and the review list. If
  `cache.state` is `cold`, the data is mostly missing: tell the user the order isn't reliable yet
  and pass on `cache.warnings`.

Results may carry:
- `provisional`: Discogs data for that record is still loading, so the place may still change.
  Say so briefly ("probably between X and Y; still loading Discogs data").
- `(place not final yet)` on a neighbour: same, for the neighbour.
- `review`: a judgement call the rules made automatically (an alias, a possible stage name, a
  person/group Discogs doesn't specify). Mention it only when it matters to the question.
- `stillLoading`: background filling is in progress. Usually it only refines exact places, but if it
  says artists are missing, records can be under the wrong letter until they load. Every record in
  the collection can already be found, so never blame loading when a record isn't found. If
  most answers are provisional, call `shelf_status` with `warm: true` once and tell the user it
  takes about 15 to 30 minutes the first time.
- `assumedYouMeant`: nothing matched exactly, so the server answered for the closest name. Say
  so in passing ("Assuming you mean For Carnation: …").
- `didYouMean`: nothing matched; these are the closest names. Offer them, shortest first.

## "Where is X?"

Call `locate`. Answer with the filing name and neighbours, e.g.:

> Cybotron files under **C**, main run, row 1: after *Curtis Mayfield – …*, before *"D" Train – …*.
> You have 3: Cosmic Cars, Clear, R-9.

If the query matched through an alias or membership (`matchedVia`), say so: "Juan Atkins →
the Model 500 records file under **Atkins**; Cybotron (a group with Atkins in it) files under **C**."
If nothing matched and there's no `didYouMean`, say it's not in the Discogs collection as vinyl.

Requests often come by voice, so names may arrive misheard ("Four Carnations" for For Carnation).
The server suggests close matches; offer those rather than asking the user to spell it.

## Cleanup mode

After friends pull records out, the user lists or photographs the pile.

1. From a photo, read every spine or cover you can. Write each as "Artist - Title". If one is
   unreadable, say which and skip it; don't guess.
2. Call `shelve` once with the whole pile.
3. Reply as a numbered list in shelf order, one line each:
   `1. Cybotron – Clear → after Cybotron – Cosmic Cars, before Cybotron – R-9`
   Group by run (main run first, then 7"s, then the friends & self section). When consecutive pile records go in the same gap,
   say "put these together".
4. List anything in `notFound`; offer the `didYouMean` options.

## Inbox shelving

New arrivals wait in a physical inbox. When the user shelves them:

1. They must be in the Discogs collection first; anything in `notFound` probably isn't added yet.
   Tell the user to add it on Discogs and ask again. (The server is read-only.)
2. Same as cleanup: `shelve` the whole batch, reply in shelf order with neighbours.
3. If any come back `provisional` (new artists not looked up yet), say the place is probably
   right and will firm up in a minute or two; offer to check again.

## Growing the exceptions list

When a filing question comes up (the user disagrees with a place, or something is on the review list):

1. Explain what the rules did and why (the `why` field).
2. Offer two to four options, including **how a library would file it** (Library of Congress
   name headings: e.g. Sun Ra and Muddy Waters in direct order; Ahmad Jamal inverted), and the
   simplest option for browsing. Recommend one.
3. Let the user pick. Never decide for them.
4. Write the exception for `data/exceptions.json`, keyed by Discogs ID (get IDs from `locate` or
   `get_release`; artist IDs appear in Discogs URLs), with `why` in the user's words:
   - Whole artist: `"<artist id>": { "name": "…", "fileAs": "Ra, Sun" | "Sun Ra", "why": "…" }`
   - Artist files with another: `"<artist id>": { "name": "…", "fileWith": <other artist id>, "why": "…" }`
   - Person or group, when Discogs doesn't say: `"<artist id>": { "name": "…", "kind": "person" | "group", "why": "…" }`
   - One record: under `releases`, `"<release id>": { "title": "…", "fileAs": "…", "why": "…" }`
   - One record with no year on Discogs: the same, with `"year": 1969` (the recording year)
   - One record that should sort by a different title: the same, with `"sortTitle": "…"`
5. Give the user the JSON snippet to paste into `data/exceptions.json` in the GitHub repo (the GitHub
   app or web editor works from the phone). Vercel redeploys on the commit; the new place applies
   within a minute or two.

If the choice is a general rule rather than one artist, also propose the wording for `rules.md`.

Rules that are settled; don't reopen them unless the user does:
- No separate classical section. Classical files by composer.
- No separate non-music section. Spoken word and instruction records file in the main alphabet.
- Groups are never filed under one member.
- Collaborations file under the credited name the user owns most of; ties go to the first named.
- 12" singles and EPs, 10"s and LP + bonus 7" all stay in the main run.
- The friends & self section holds gifts from friends and the user's own releases only. To move a
  record in or out, the user changes its folder on Discogs (the connector is read-only); the
  server picks it up within a minute.
- A solo project name goes under the person's surname only when the user owns two or more of that
  person's names (Model 500 + Triple XXX → Atkins); otherwise as written (Grouper at G).

When there are many open questions (a review list, a big influx), interview the user: batches of a
few names at a time as multiple choice, one question per kind of decision, not open-ended prose.

## Row estimate

`data/shelf.json` holds the Discogs release ID of the first record on row 2. If the user says the
rows changed ("row 2 now starts with X"), find X's release ID with `locate` and give the user the new
value to commit.

## Reviewing auto-decisions

When the user asks what needs checking, call `shelf_status` and go through `review` a few at a time,
grouped by kind (aliases, possible stage names, person or group unknown, classical without a
composer). For each, say where it files now and ask whether that's right. Record any changes as
exceptions, as above.
