# record-shelf

**Ask your record shelf where things go.**

Your records live on [Discogs](https://www.discogs.com). record-shelf works out a browsable shelf
order from that collection, and Claude tells you where any record goes, standing at the shelf with
your phone:

```text
You:     Where's Zanov – Green Ray?

Claude:  Main run, under Z: after Val Young – Seduction, before Zanov – In Course Of Time.
```

Hand it a pile after friends have been pulling records, or a photo of the new arrivals:

```text
You:     Put these back: Essence – Moments In House, The Kyoto Imperial Court Music
         Orchestra – Gagaku, Admiral Dele Abiodun – It's Time For Juju Music.

Claude:  1. Admiral Dele Abiodun & His Top Hitters Band – It's Time For Juju Music →
            under A, with Abiodun: the very start of the run, before Colonel Abrams
         2. Essence – Moments In House → under E: after ESG – Step Off,
            before Ester – Got To Go
         3. The Kyoto Imperial Court Music Orchestra – Gagaku → under K: after Kraftwerk,
            before L.A. Dream Team
```

And it says why:

```text
You:     Why is Model 500 with Juan Atkins?

Claude:  Model 500 is one of Juan Atkins's names, and you have records under three
         of them, so they all file together under Atkins.
```

It can also print QR labels for the outer sleeves of hard-to-identify records (Cyrillic or
Japanese titles, blank labels, test pressings): eight to a Letter page, each with the artist and
title, year, country and a QR code to the record's Discogs page. Ask for "QR labels for …".

People file by surname, bands as written, solo projects with the person once you own more than
one of their names, classical by composer, and each artist's records oldest first. The full rules
are in [`rules.md`](rules.md); your own calls go in [`data/exceptions.json`](data/exceptions.json).

**Status:** early, a work in progress.

## Get started

You'll need a Discogs account with your collection on it, a free [Vercel](https://vercel.com)
account, and Claude with custom connectors (claude.ai, desktop or mobile).

1. **Fork this repo** and import it into Vercel. No build settings needed. The exceptions in
   `data/exceptions.json` are one collection's calls: empty the lists to start fresh. In
   `data/shelf.json`, set `row2StartReleaseId` and `separateFolder` to `null`, or to your own.
2. **Add three environment variables** in Vercel:
   - `DISCOGS_TOKEN`: a personal access token (Discogs → Settings → Developers). The server
     only reads, but the token itself can change your account, so keep it in Vercel only.
   - `DISCOGS_USERNAME`: whose collection to shelve
   - `MCP_SECRET`: a long random string, e.g. from `openssl rand -hex 24`
3. **Add storage:** in the project's Storage tab, create a Blob store with Private access and connect
   it. Without it, Vercel can drop the Discogs data, and the order is unreliable while it reloads.
4. **Deploy**, then add a custom connector on claude.ai (Settings → Connectors) with the URL
   `https://<your-project>.vercel.app/mcp/<MCP_SECRET>`. Anyone with this URL can query your
   shelf, so keep it private.
5. **Add the skills:** zip [`skill/record-shelf`](skill/record-shelf) and upload it under
   Settings → Capabilities → Skills. For QR labels, do the same with
   [`skill/record-shelf-labels`](skill/record-shelf-labels), and turn on code execution.
6. **Ask:** "Where is …?" The first answers come quickly; the full shelf takes about half an hour
   to settle while it reads Discogs in the background.

## More

- [How it works](docs/how-it-works.md): tools, caching, local development.
- [The rules](rules.md), [the history](HISTORY.md) and [the backlog](BACKLOG.md).
