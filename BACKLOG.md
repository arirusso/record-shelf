# Backlog

Open work, roughly in order. Filing decisions themselves live in `data/exceptions.json`; the
reasoning behind past decisions is in `HISTORY.md`.

## Next

- **Row estimate.** The main run is about to be physically re-ordered. Once it is, set
  `row2StartReleaseId` in `data/shelf.json` to the first record on row 2.
- **Friends & self section.** Create the Discogs collection folder, move the records into it, add
  the ones not yet in the collection, then set `separateFolder` in `data/shelf.json`. A few gifted
  records aren't on Discogs at all; they're shelved by hand unless someone submits them.

## Later

- **Order the 7" run and the friends & self section.** Both are left out of the tools for now; add
  `"sevens"` and/or `"separate"` to `orderedRuns` in `data/shelf.json` once they're physically
  arranged. Decide then whether gifted 7"s stay in the section or join the 7" run.
- **CDs in the friends & self section.** Out of scope for now; the server only handles vinyl.
- **Provisional filing calls to revisit:** Papa M (both of David Pajo's projects), Mr. Fingers under
  Heard, Three Generations at T. Each is marked "for now" or "probably" in its exception.

## Ideas, not planned

- **Exceptions from a chat.** Today an exception is a commit to `data/exceptions.json`. Moving them
  to a writable store (e.g. Vercel Edge Config) would let Claude record them directly, at the cost
  of git history.
- **Moving records between folders from the phone.** Would need a write tool on the connector,
  which ends the read-only guarantee. Done from a laptop session for now.
- **A printable shelf list** in order, for re-shelving from scratch.
