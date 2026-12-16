# Backlog

Open work, roughly in order. Filing decisions themselves live in `data/exceptions.json`; the
reasoning behind past decisions is in `HISTORY.md`.

## Next

- **Friends & self records not on Discogs.** A few gifted records have no Discogs release; they're
  shelved by hand unless someone submits them.

## Later

- **A `label_data` tool for QR labels.** The labels skill picks each label's fields out of
  `get_release` itself. A read-only tool returning the exact fields (romanised names, original
  year, label name and catalog number as separate fields) would take that work off Claude and
  stop a catalog number wrapping mid-way.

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
