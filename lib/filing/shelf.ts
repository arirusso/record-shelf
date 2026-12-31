// Computes the whole shelf order from the collection plus Discogs facts. Pure and deterministic:
// nothing about positions is stored, so a big influx just produces a new order.

import { SECTION_ORDER, type CollectionItem, type FilingInput, type Identity, type Section, type ShelfEntry } from "../types";
import { artistIdentity, personIdentity, VARIOUS } from "./identity";
import { displayName, dropLeadingArticle, fileAsFiling, isVariousName, latinTitle, sortKey } from "./normalize";

const VINYL_FORMATS = new Set(["Vinyl", "Flexi-disc", "Lathe Cut", "Acetate"]);
const NOT_SEVEN = new Set(['12"', '10"', "LP"]);

export function isVinyl(item: CollectionItem): boolean {
  return item.formats.some((f) => VINYL_FORMATS.has(f.name));
}

/**
 * Records in the separate folder (friends & self) form their own section, whatever the format.
 * Otherwise 7"s (including 7" boxes) get their own run; LPs, 10"s, 12"s and LP + bonus 7" share the main run.
 */
export function sectionOf(item: CollectionItem, input?: Pick<FilingInput, "exceptions" | "separateFolderId">): Section {
  if (input?.separateFolderId && item.folderId === input.separateFolderId) return "separate";
  const override = input?.exceptions.releases[String(item.releaseId)]?.section;
  if (override) return override;
  const descriptions = item.formats
    .filter((f) => VINYL_FORMATS.has(f.name))
    .flatMap((f) => f.descriptions);
  const hasSeven = descriptions.includes('7"');
  const hasBigger = descriptions.some((d) => NOT_SEVEN.has(d));
  return hasSeven && !hasBigger ? "sevens" : "main";
}

export function isTestPressing(item: CollectionItem): boolean {
  return item.formats.some((f) => f.descriptions.includes("Test Pressing"));
}

export function creditedLine(item: CollectionItem): string {
  const last = item.artists.length - 1;
  return item.artists
    .map((a, i) => {
      const name = displayName(a.anv || a.name);
      if (i === last) return name;
      const join = (a.join ?? "").trim();
      return !join || join === "," ? `${name}, ` : `${name} ${join} `;
    })
    .join("");
}

interface Candidates {
  identities: Identity[];
  fixed: boolean;
  provisional: string[];
  review: string[];
  composers: boolean;
}

function candidatesFor(item: CollectionItem, input: FilingInput): Candidates {
  const provisional: string[] = [];
  const review: string[] = [];

  const ex = input.exceptions.releases[String(item.releaseId)];
  if (ex?.fileAs || ex?.fileWith !== undefined) {
    let identity: Identity;
    if (ex.fileAs) {
      identity = { ...fileAsFiling(ex.fileAs), rule: `exception: ${ex.why ?? `file as "${ex.fileAs}"`}` };
    } else {
      const facts = input.artists.get(ex.fileWith!);
      const credited = item.artists.find((a) => a.id === ex.fileWith);
      const name = facts?.name ?? credited?.name ?? input.exceptions.artists[String(ex.fileWith)]?.name;
      const inner = name
        ? artistIdentity(ex.fileWith!, name, input)
        : { key: "", display: `artist ${ex.fileWith}`, rule: "", provisional: "artist not looked up yet" };
      identity = { ...inner, rule: `exception: ${ex.why ?? `files with ${inner.display}`}` };
    }
    return { identities: [identity], fixed: true, provisional, review, composers: false };
  }

  if (item.artists.length === 0 || isVariousName(item.artists[0].name)) {
    return { identities: [VARIOUS], fixed: true, provisional, review, composers: false };
  }

  let composers = false;
  let people = item.artists.map((a) => artistIdentity(a.id, a.name, input));
  if (item.genres.includes("Classical")) {
    const credits = input.credits.get(item.releaseId);
    if (!credits) {
      provisional.push("composer credits not loaded yet");
    } else if (credits.composers.length === 0) {
      const performer = people[0];
      if (performer.rule.startsWith("group")) {
        review.push(`"${item.title}" is tagged Classical but Discogs lists no composer; filed by performer ${performer.display}`);
      }
    } else {
      composers = true;
      people = credits.composers.map((c) => personIdentity(c.id, c.name, input, "composer, by surname"));
    }
  }

  const unique: Identity[] = [];
  for (const p of people) if (!unique.some((u) => u.key === p.key)) unique.push(p);
  for (const p of unique) {
    if (p.provisional) provisional.push(`${p.display}: ${p.provisional}`);
  }
  return { identities: unique, fixed: false, provisional, review, composers };
}

function dedupe(ids: Identity[]): Identity[] {
  return ids.filter((id, i) => ids.findIndex((x) => x.key === id.key) === i);
}

function compareStrings(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * What a title sorts by. At Various the title is the filing name, so it's treated like one: no leading
 * article, and the Latin-script half of a parallel title. Elsewhere it only breaks ties within a year.
 */
function titleKey(entry: ShelfEntry, exceptions: FilingInput["exceptions"]): string {
  const { title, releaseId } = entry.item;
  const override = exceptions.releases[String(releaseId)]?.sortTitle;
  if (override) return sortKey(override);
  return entry.identity.key === VARIOUS.key ? sortKey(dropLeadingArticle(latinTitle(title))) : sortKey(title);
}

/**
 * A solo project files with the person only when the collector owns vinyl under two or more of their
 * names (Model 500 + Triple XXX → Atkins). With just one (Rhythim Is Rhythim, no other Derrick
 * May), it stays under its own name, until a second name arrives. Computed, never stored.
 */
function settleProjectNames(vinyl: CollectionItem[], input: FilingInput) {
  const namesPerKey = new Map<string, Set<number>>();
  for (const item of vinyl) {
    for (const a of item.artists) {
      const key = artistIdentity(a.id, a.name, input).key;
      if (!namesPerKey.has(key)) namesPerKey.set(key, new Set());
      namesPerKey.get(key)!.add(a.id);
    }
  }
  return (identity: Identity): Identity => {
    if (!identity.ownName) return identity;
    const names = namesPerKey.get(identity.key)?.size ?? 0;
    if (names < 2) return identity.ownName;
    return { ...identity, rule: `${identity.rule} (you have records under ${names} of their names)`, ownName: undefined };
  };
}

export function buildShelf(input: FilingInput): ShelfEntry[] {
  const vinyl = input.items.filter(isVinyl);
  const settle = settleProjectNames(vinyl, input);
  const candidates = new Map(
    vinyl.map((item) => {
      const c = candidatesFor(item, input);
      return [item, { ...c, identities: dedupe(c.identities.map(settle)) }];
    }),
  );

  // "Owns the most of" counts vinyl records crediting each filing name, leaving out the separate
  // section: those records are shelved apart, so they shouldn't pull others toward their names.
  const owned = new Map<string, number>();
  for (const [item, c] of candidates) {
    if (sectionOf(item, input) === "separate") continue;
    for (const id of c.identities) owned.set(id.key, (owned.get(id.key) ?? 0) + 1);
  }

  const entries: ShelfEntry[] = vinyl.map((item) => {
    const c = candidates.get(item)!;
    let identity = c.identities[0];
    for (const id of c.identities.slice(1)) {
      if ((owned.get(id.key) ?? 0) > (owned.get(identity.key) ?? 0)) identity = id;
    }
    if (!c.fixed && c.identities.length > 1) {
      const n = owned.get(identity.key) ?? 0;
      const kind = c.composers ? "mixed composers" : "collaboration";
      identity = {
        ...identity,
        rule: `${kind}: files under ${identity.display}, the credited name you own most of (${n})${
          c.identities.some((i) => i.key !== identity.key && (owned.get(i.key) ?? 0) === n)
            ? "; tie, so the first named"
            : ""
        }`,
      };
    } else if (c.composers) {
      identity = { ...identity, rule: "classical: files by composer" };
    }

    const masterYear = item.masterId ? input.masterYears.get(item.masterId) : undefined;
    const provisional = [...c.provisional];
    let year: number;
    let yearSource: ShelfEntry["yearSource"];
    if (masterYear && masterYear > 0) {
      year = masterYear;
      yearSource = "master";
    } else if (item.year > 0) {
      year = item.year;
      yearSource = "pressing";
      if (item.masterId && masterYear === undefined) provisional.push("original year not loaded yet");
    } else if (input.exceptions.releases[String(item.releaseId)]?.year) {
      year = input.exceptions.releases[String(item.releaseId)].year!;
      yearSource = "exception";
    } else {
      year = 9999;
      yearSource = "unknown";
    }

    return {
      item,
      section: sectionOf(item, input),
      position: 0,
      identity,
      year,
      yearSource,
      credited: creditedLine(item),
      provisional,
      review: identity.review ? [...c.review, identity.review] : c.review,
    };
  });

  const titles = new Map(entries.map((e) => [e, titleKey(e, input.exceptions)]));
  entries.sort((a, b) => {
    if (a.section !== b.section) return SECTION_ORDER.indexOf(a.section) - SECTION_ORDER.indexOf(b.section);
    if (a.identity.key !== b.identity.key) return compareStrings(a.identity.key, b.identity.key);
    const ta = titles.get(a)!;
    const tb = titles.get(b)!;
    if (a.identity.key !== VARIOUS.key && a.year !== b.year) return a.year - b.year;
    if (ta !== tb) return compareStrings(ta, tb);
    // Copies of the same record: Various only gets here by title, so compare the year there too.
    if (a.year !== b.year) return a.year - b.year;
    const testFirst = Number(isTestPressing(b.item)) - Number(isTestPressing(a.item));
    if (testFirst) return testFirst;
    return a.item.releaseId - b.item.releaseId || a.item.instanceId - b.item.instanceId;
  });

  const counters: Record<Section, number> = { main: 0, sevens: 0, separate: 0 };
  for (const e of entries) e.position = counters[e.section]++;

  const row2 = input.row2StartReleaseId
    ? entries.find((e) => e.section === "main" && e.item.releaseId === input.row2StartReleaseId)
    : undefined;
  if (row2) {
    for (const e of entries) if (e.section === "main") e.row = e.position >= row2.position ? 2 : 1;
  }
  return entries;
}

/** The nearest records still on the shelf on either side, skipping any that are in the pile. */
export function neighbours(shelf: ShelfEntry[], entry: ShelfEntry, skip: Set<ShelfEntry> = new Set()) {
  const run = shelf.filter((e) => e.section === entry.section);
  const at = run.indexOf(entry);
  let before: ShelfEntry | undefined;
  let after: ShelfEntry | undefined;
  for (let i = at - 1; i >= 0; i--) if (!skip.has(run[i])) { before = run[i]; break; }
  for (let i = at + 1; i < run.length; i++) if (!skip.has(run[i])) { after = run[i]; break; }
  return { before, after };
}
