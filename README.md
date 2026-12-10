# record-shelf

A "smart order" shelving system for a vinyl collection: a read-only [Discogs](https://www.discogs.com)
MCP server on Vercel, plus a Claude skill that uses it. Ask Claude (on the phone, at the shelf)
"where is Cybotron?", or hand it a photo of a pile of records and get them back in shelf order with
the neighbours for each.

- **Discogs is the source of truth.** No shelf positions are stored. The order is computed from
  [`rules.md`](rules.md) plus the collection each time, so a hundred new records at once can't break it.
- **The rules are code**, in [`lib/filing/`](lib/filing), tested in [`tests/`](tests). Hand-made
  decisions live in [`data/exceptions.json`](data/exceptions.json), keyed by Discogs ID.
- **The skill** is in [`skill/record-shelf/SKILL.md`](skill/record-shelf/SKILL.md).

## Tools

| Tool | What it does |
|---|---|
| `locate(query)` | Where records file, by any credited name, alias, real name, group member or title, with neighbours |
| `shelve(items)` | A pile in shelf order, with the records still on the shelf either side of each |
| `get_collection` | The shelf in order, paged, filterable by run and filing-name prefix |
| `get_release` | Discogs details for one release, plus where the copy files and why |
| `shelf_status` | Cache completeness, detected evictions, and auto-decisions worth reviewing |

All tools are read-only. The Discogs client only sends GET requests.

## How data is cached

Per-artist facts (person or group, aliases, members), original years and classical composer
credits need about 1,500 Discogs calls in total, far too many for one request at 60 calls a
minute. They're kept in Vercel's [Runtime Cache](https://vercel.com/docs/runtime-cache), behind a
short in-memory cache:

- **Collection:** before each use, two cheap Discogs calls compare the newest "date added", the
  item count and each folder's count with the cached copy, and re-download (about 10 calls) only
  if something changed. Folder counts catch records moved between folders, which is how the
  optional separate section (`separateFolder` in `data/shelf.json`) is kept.
- **Artist facts, original years, composer credits:** one cache entry each, long-lived. Missing
  ones are fetched as needed for the question being answered, and the rest are filled in the
  background (a run lasts up to 4 minutes, then starts the next one).
- Answers mark anything whose Discogs data hasn't loaded yet as **provisional**. If Vercel evicts
  the cache, it refills the same way, and `shelf_status` reports it.

## Endpoint protection

The server lives at `/mcp/<MCP_SECRET>`. Any other path returns 404. The data is public, but the
Discogs token's rate limit isn't, so the URL is the key: keep it private.

## Local development

```bash
npm install
```

Copy `.env.example` to `.env.local` (gitignored) and fill in `DISCOGS_TOKEN`, `DISCOGS_USERNAME`
and `MCP_SECRET`.

```bash
npm test
```

```bash
npm run build && npm start
```

The local endpoint is `http://localhost:3000/mcp/<MCP_SECRET>`. Locally the Runtime Cache falls
back to memory, so the cache starts empty on each restart. Set `WARM_SECONDS=3000` to let one
background run fill everything.

## Deploy

1. Push this repo to GitHub and import it into Vercel (framework: Next.js, no build settings needed).
2. In Vercel → Project → Settings → Environment Variables, add (Production and Preview, marked Sensitive):
   - `DISCOGS_TOKEN`: a Discogs personal access token (Discogs → Settings → Developers → Generate new token)
   - `MCP_SECRET`: a new random string (`openssl rand -hex 24`), not the local one
   - `DISCOGS_USERNAME`: the Discogs user whose collection is shelved
3. Redeploy.
4. On claude.ai (web): Settings → Connectors → Add custom connector, URL
   `https://<your-project>.vercel.app/mcp/<MCP_SECRET>`.
5. On claude.ai: Settings → Capabilities → Skills → upload `skill/record-shelf` (zip the folder).
6. In a chat, ask Claude to run `shelf_status` with `warm: true` once. The first fill takes about
   30 minutes in the background.
7. Test from the Android app: "Where is Cybotron?"

The Discogs token has full access to the Discogs account (Discogs has no read-only tokens), so
keep it only in `.env.local` and Vercel. Revoke it any time under Discogs → Settings → Developers.

## Project notes

- `rules.md`: the filing rules.
- `HISTORY.md`: why things are the way they are.
- `BACKLOG.md`: what's next.
