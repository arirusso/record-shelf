# Shelving rules

The point: the shelves should be easy to browse in person. Friends should feel encouraged to
look, and find some sense of order.

Discogs is the source of truth. No shelf positions are stored anywhere: the order is computed
from these rules plus the Discogs collection every time, so a big influx can't break anything.
The code is in `lib/filing/`; the tests in `tests/filing.test.ts` are built from the examples here.

## Scope

Vinyl only. CD, CDr, File, VHS, DVD and Laserdisc are ignored. A release that comes with both
an LP and a CD counts as vinyl.

## Runs

- **Main run:** LPs, 10"s, 12" singles and EPs, and LPs that come with a bonus 7".
- **7" run:** 7"s, multi-7" sets and 7" boxes, in their own separate run.

Both use the same ordering rules. Gifts from friends and the collector's own releases file in the
main run like any other record when they're 12" or 10" (single, EP or LP). Those on 7" or other
media stay outside it, shelved by hand.

**For now only the main run is placed.** `orderedRuns` in `data/shelf.json` lists the runs the
tools give places for (currently `["main"]`). Records in the 7" run are still found and named by
run, but get no neighbours until their run is added to the list. The row estimate covers only the
main run.

**Optional separate section** (not in use). One Discogs collection folder can be shelved apart from
both runs, in every vinyl format. `data/shelf.json` names the folder (`separateFolder`; `null` = no
section, the current setting) and what to call it (`separateLabel`). A record is in the section
exactly when it's in that folder, so moving a record in or out happens on Discogs. Records in the
section don't count toward "owns the most of" (see Collaborations), because they're shelved apart.

## Main order: alphabetical by filing name

- Ignore a leading "The": The Cramps → **C**.
- Strip Discogs disambiguation suffixes like "(2)". Ignore accents (Adé sorts as Ade).
- Numbers sort before letters.
- People file by surname: Roy Ayers → **Ayers, Roy**. Particles are dropped from the sort:
  Ludwig van Beethoven → **Beethoven**. "Jr." and "Sr." are ignored.
- Honorifics are dropped before a full name (King Sunny Adé → **A**), but kept when they're part
  of a stage name, meaning only one word would be left (Captain Beefheart → **C**, Dr. John → **D**).
  "Duke" and "Count" aren't treated as honorifics: Duke Ellington → **E**, Count Basie → **B**.
- Cyrillic names get a transliterated filing name (simple BGN/PCGN-style): Иосиф Уссер → **Usser, Iosif**.

## Aliases and groups

- A solo project name files under the person's surname **only when the collector owns records under two or
  more of that person's names**: Model 500, Triple XXX and Audio Tech → **Atkins**; Psyche and Carl
  Craig → **Craig**; Arpanet and Glass Domain → **Donald**. With only one of their names, a project
  files as written: Rhythim Is Rhythim at **R** (no other Derrick May), Grouper at **G**. This is
  computed from the collection, so buying a second name moves both. ("Converge" is the test: does
  filing under the person bring disparate releases together?)
- A project name is one that shares no word with the person's Discogs real name. A name that shares
  one is the person's own name and never moves: Alice Coltrane (née McLeod) → **Coltrane**, David
  Bowie (David Jones) → **Bowie**, Prince → **P**.
- Groups keep their own name: Cybotron → **C**. A group is never filed under one member.
- Bands named after their leader file under the leader: John Coltrane Quartet → **Coltrane**,
  Roy Ayers Ubiquity → **Ayers**, Jimi Hendrix Experience → **Hendrix**, Jeff Lorber Fusion →
  **Lorber**. The server detects this when the band's name starts with a member's full name.
- Exceptions: Band of Gypsys → **Hendrix**; The Tony Williams Lifetime → **L** (as "Lifetime");
  Captain Beefheart & His Magic Band → **C**; Model 500 → **Atkins** (Discogs calls it a group);
  Aerial M and Papa M → **Papa M**, for now. Side projects can be sent to the main name the same
  way: Gescom → **Autechre**, Pailhead → **Ministry**, Greg Sage → **Wipers**.

## Classical

Filed by composer, mixed in with everything else. There is no separate classical section. A
record tagged Classical files under the composer credited on Discogs ("Composed By"). If Discogs
lists no composer, it files by performer and shows up in the review list. An album shared by several
composers can be sent to the most famous one by exception: New Music In Quarter-Tones → **Ives**.

## Non-music

Spoken word, instruction and other non-music records have no section of their own. They file
normally in the main alphabet: an autogenic training LP by Iosif Usser → **Usser**.

## Collaborations, splits, mixed composers

File under whichever credited name the collector owns the most vinyl of, to avoid fragmentation. On a tie,
the first-named. Aliases and leader bands count toward the person they file under.

## Various

Various, Unknown Artist and No Artist all file together as **Various** at V, sorted by title:

- Ignore a leading "The", "A" or "An": The Jasmine Isle → **J**.
- For a parallel title ("X = Y" on Discogs), use the part in Latin script:
  セガ・ゲーム・ミュージック … = Sega Game Music … → **S**.
- A release exception can set the title to sort by (`sortTitle`).

## Within one filing name

Chronological by original release year (the Discogs master's year, not the pressing year), then
by title. Records without a master use their pressing year. When Discogs has no year at all, use the
recording year, set as a release exception (`year`): Herbie Hancock, Traces → 1969. Without one, the
record goes last within its name.

When the same title by the same name appears more than once in the same year, test pressings file
before the regular release. Discogs marks them "Test Pressing" in the format. Copies that still tie go
by Discogs release ID.

## Row estimate

There are two long rows in the main run. `data/shelf.json` holds one value: the Discogs release
ID of the first record on row 2. Everything before it is row 1. Leave it `null` for no estimate.

## When Discogs doesn't say

- When Discogs doesn't say whether an artist is a person or a group, a two-word name whose first word
  is a common given name is treated as a person and filed by surname: Ben Blohowiak → **Blohowiak,
  Ben**. Anything else is filed as written: Big Gold Belt → **B**.
- The review list gets the ones that could be a person: every two-word name, whichever way it was
  filed, and longer names that start with a common given name. Other longer names, like Big Gold
  Belt, aren't flagged. An exception (`kind` or `fileAs`) settles a flagged name.
- "Doesn't say" means Discogs lists no real name, no groups and no members.
- The given names are in `data/given-names.json`, taken from US Census data. Initials ("J. Smith"),
  hyphenated names and names of three or more words are never guessed.
- A person whose Discogs real name shares no word with their name (Sun Ra, real name Herman Poole
  Blount) is filed by "surname" (Ra) and goes on the review list as a possible stage name.

## Exceptions

`data/exceptions.json`, keyed by Discogs ID so a renamed artist or retitled release keeps its
exception. Two kinds:

```json
{
  "artists": {
    "298013": { "name": "The Tony Williams Lifetime", "fileAs": "Lifetime", "why": "..." },
    "<id>":   { "name": "Band Of Gypsys", "fileWith": 110593, "why": "files with Jimi Hendrix" }
  },
  "releases": {
    "<release id>": { "title": "...", "fileAs": "Hendrix, Jimi", "section": "main", "why": "..." },
    "<release id>": { "title": "...", "year": 1969, "sortTitle": "...", "why": "..." }
  }
}
```

- `fileAs` is the filing name as it would read on a divider card, e.g. "Lifetime" or "Ayers, Roy".
  It's compared ignoring case, accents and punctuation, so "Ayers, Roy" files together with Roy Ayers.
- `fileWith` files an artist wherever another artist (by Discogs ID) files.
- `kind` says whether an artist is a `"person"` (files by surname) or a `"group"` (files as
  written), for artists Discogs doesn't describe, e.g. `{ "name": "Laurie Spiegel", "kind": "person" }`.
- `year` (releases only) is used only when Discogs has no year for the record; a Discogs year wins.
- `sortTitle` (releases only) replaces the title for sorting. It's used exactly as given.
- `why` records the decision in the collector's words.

The list grows over time. When a new filing question comes up, the skill offers options,
including how libraries would handle it, the collector picks, and the choice is recorded here.
