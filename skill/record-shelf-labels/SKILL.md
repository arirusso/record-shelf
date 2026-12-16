---
name: record-shelf-labels
description: Makes a printable PDF of QR labels for the user's records (8 per US Letter page, 3.75 x 2.5 in), each with a QR code to the record's Discogs page, the artist and title (romanised, with the original script), year, country, pressing details and a note. Use when the user asks for QR labels, a label sheet, or sleeve labels for records. Needs the record-shelf connector (locate, get_release) and code execution.
---

# QR labels for records

Labels go in the outer sleeve of records that are hard to identify: Cyrillic or Japanese
titles, blank or opaque labels, test pressings, white labels. Scanning the QR code opens the
record's Discogs page.

This skill is new. If something here doesn't work, say what happened plainly so it can be
fixed; don't work around it silently.

## Rules

- **Read-only.** Never change anything in Discogs.
- **Copy, don't retype.** Release IDs, Discogs titles, countries, label names and catalog numbers
  come from the tools' answers, copied exactly. Never from memory, never guessed. (The one
  thing dropped is Discogs' placeholder catalog number `none`; the script does that.)
- **Notes come from the user only.** Never invent a note. A label with no note still prints an
  empty note line, for writing on by hand.

## Steps

1. **First run in a chat:** check the sandbox. Run
   `python3 scripts/make_labels.py --check-fonts` (path relative to this skill's folder).
   If reportlab is missing, run `pip install reportlab` and check again. If
   `missingCharacters` is not empty, those characters (usually Japanese) can't print: tell the
   user before making the sheet.

2. **Find each record.** The user names records, sends Discogs links or a photo.
   - For a Discogs link, the release ID is the number after `/release/`.
   - Otherwise call `locate` with the artist and/or title. Use the match that is in the
     collection. If more than one copy or version matches, ask which one; don't pick.
   - Records you can't find: list them, ask, and carry on with the rest.

3. **Get the details.** Call `get_release` for each release ID.

4. **Fill each label** from that answer:

   | Field | From |
   |---|---|
   | `releaseId` | `releaseId` |
   | `artist` | `artists`. The server romanises Cyrillic credits but not Japanese: if `artists` isn't Latin script, romanise it (modified Hepburn, family name last, e.g. 如月小春 → Koharu Kisaragi) |
   | `artistOriginal` | `artists` exactly as returned, when it isn't Latin script; otherwise leave it out |
   | `title` | `title` if it is Latin script. If it is in another script, romanise it: Russian and other Cyrillic with BGN/PCGN, Japanese with modified Hepburn. If Discogs gives "Original = English", use the English part |
   | `titleOriginal` | When the title isn't Latin script: `title` exactly as returned, or for "Original = English" only the part before " = " |
   | `translation` | A short English translation of a title that isn't in English, for Cyrillic and Japanese titles. Leave out if the title is already English |
   | `year` | The year in brackets at the end of `onShelf[0].record`: the original year the shelf files by |
   | `pressedYear` | `year` from `get_release`, only when it differs from the above and isn't 0 |
   | `country` | `country` |
   | `pressing` | Any of these words in `formats`: Test Pressing, White Label, Promo, Etched, Single Sided |
   | `note` | Only what the user said for that record. Up to about 120 characters fits (4 lines); if a note is longer, say so and ask the user to shorten it rather than cutting it yourself |
   | `labelLine` | The first entry of `labels`, exactly as returned. One exception: Discogs writes `none` when there is no catalog number; the script leaves a trailing `none` off, so copy the entry as it is |

5. **Make the sheet.** Write `{"labels": [...]}` to `labels.json`, in the order the user gave the
   records, and run `python3 scripts/make_labels.py labels.json record-labels.pdf`. It prints a
   summary: `missingCharacters` (text that couldn't print) and `cutShort` (fields shortened
   with "…" to fit).

6. **Hand it over.** Give the user the PDF. Then a short table of what's on each label
   (artist, title, year, country) so they can check it against the records before printing.
   Mention anything in `missingCharacters` or `cutShort`. Then the printing tips below.

## Printing tips (tell the user)

- Print on US Letter at **100% / Actual size**, with "Fit to page" off.
- Check the 1-inch bar at the top of the page with a ruler, or a label: 3.75 × 2.5 in. If it's
  off, the printer scaled it.
- Try plain paper first, then card stock. Cut along the dashed lines.
- Scan a code or two with a phone camera before cutting them all.
- The dark strip marks the label as added by the collector, not part of the original release.
