# record-shelf

**Ask your record shelf where things go.**

Your records live on [Discogs](https://www.discogs.com). record-shelf works out a browsable shelf
order from that collection, and Claude tells you where any record goes, standing at the shelf with
your phone:

```text
You:     Where's Cybotron – Clear?

Claude:  Main run, under C: after Cybotron – Cosmic Cars, before Cybotron – R-9.
```

Hand it a pile after friends have been pulling records, or a photo of the new arrivals:

```text
You:     Put these back: Jah Wobble, Billy Idol, Cybotron – Clear.

Claude:  1. Cybotron – Clear → after Cosmic Cars, before R-9
         2. Billy Idol – Rebel Yell → under I: after Hurl, before Imatran Voima
         3. Jah Wobble → under W: after Wire – 154, before Robert Wyatt
```

And it says why:

```text
You:     Why is Model 500 with Juan Atkins?

Claude:  Model 500 is one of Juan Atkins's names, and you have records under three
         of them, so they all file together under Atkins.
```

People file by surname, bands as written, solo projects with the person once you own more than
one of their names, classical by composer, and each artist's records oldest first. The full rules
are in [`rules.md`](rules.md); your own calls go in [`data/exceptions.json`](data/exceptions.json).

**Status:** early, a work in progress. The main run (LPs, 10"s, 12"s) is in shelf order; the 7"
run and a separate friends & self section come later.

## Get started

You'll need a Discogs account with your collection on it, a free [Vercel](https://vercel.com)
account, and Claude with custom connectors (claude.ai, desktop or mobile).

1. **Fork this repo** and import it into Vercel. No build settings needed. The exceptions in
   `data/exceptions.json` are one collection's calls: empty the lists to start fresh.
2. **Add three environment variables** in Vercel:
   - `DISCOGS_TOKEN`: a personal access token (Discogs → Settings → Developers)
   - `DISCOGS_USERNAME`: whose collection to shelve
   - `MCP_SECRET`: a long random string, e.g. from `openssl rand -hex 24`
3. **Deploy**, then add a custom connector on claude.ai (Settings → Connectors) with the URL
   `https://<your-project>.vercel.app/mcp/<MCP_SECRET>`.
4. **Add the skill:** zip [`skill/record-shelf`](skill/record-shelf) and upload it under
   Settings → Capabilities → Skills.
5. **Ask:** "Where is …?" The first answers come quickly; the full shelf takes about half an hour
   to settle while it reads Discogs in the background.

## Good to know

- **Discogs is the source of truth.** Nothing is stored about where records sit: add or move a
  record on Discogs and the order follows.
- **It only reads.** The server never changes your Discogs account. Your token can, so keep it in
  Vercel and nowhere else.
- **The URL is the key.** Anyone with it can query your shelf, so keep it private.
- **It's free to run** on Vercel's Hobby plan.

## More

- [How it works](docs/how-it-works.md): tools, caching, local development.
- [The rules](rules.md), [the history](HISTORY.md) and [the backlog](BACKLOG.md).
