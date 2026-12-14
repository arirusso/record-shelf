// Name normalisation for filing. Pure functions; everything here is unit-tested.

const CYRILLIC: Record<string, string> = {
  а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ё: "e", ж: "zh", з: "z", и: "i",
  й: "y", к: "k", л: "l", м: "m", н: "n", о: "o", п: "p", р: "r", с: "s", т: "t",
  у: "u", ф: "f", х: "kh", ц: "ts", ч: "ch", ш: "sh", щ: "shch", ъ: "", ы: "y",
  ь: "", э: "e", ю: "yu", я: "ya", і: "i", ї: "yi", є: "ye", ґ: "g", ў: "u",
};

const SPECIAL_LATIN: Record<string, string> = {
  ø: "o", æ: "ae", œ: "oe", ß: "ss", ł: "l", đ: "d", ð: "d", þ: "th", ı: "i",
};

/** Transliterates Cyrillic to Latin (simple BGN/PCGN-style, ASCII only). */
export function transliterate(s: string): string {
  let out = "";
  for (const ch of s) {
    const lower = ch.toLowerCase();
    const t = CYRILLIC[lower];
    if (t === undefined) {
      out += ch;
    } else if (ch !== lower && t.length > 0) {
      out += t[0].toUpperCase() + t.slice(1);
    } else {
      out += t;
    }
  }
  return out;
}

/** Removes accents and folds special Latin letters: "Adé" → "Ade", "Jóhannsson" → "Johannsson". */
export function foldAccents(s: string): string {
  let out = "";
  for (const ch of s.normalize("NFKD").replace(/\p{M}/gu, "")) {
    const lower = ch.toLowerCase();
    const t = SPECIAL_LATIN[lower];
    out += t === undefined ? ch : ch === lower ? t : t[0].toUpperCase() + t.slice(1);
  }
  return out;
}

/** Strips a Discogs disambiguation suffix: "Prince (2)" → "Prince". */
export function stripDisambiguation(name: string): string {
  return name.replace(/\s*\(\d+\)\s*$/, "").trim();
}

/** Readable Latin form of a credited name: no "(2)", Cyrillic transliterated. Accents kept for display. */
export function displayName(name: string): string {
  return transliterate(stripDisambiguation(name)).trim();
}

/** Comparable key: Latin, no accents, lowercase, punctuation removed, "&" kept as "and". */
export function sortKey(s: string): string {
  return foldAccents(transliterate(s))
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/['’`´]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

/** Drops a leading English "The". */
export function dropLeadingThe(s: string): string {
  return s.replace(/^the\s+/i, "");
}

/** Drops a leading English article: "The Jasmine Isle" → "Jasmine Isle". For titles, not names. */
export function dropLeadingArticle(s: string): string {
  return s.replace(/^(the|an|a)\s+(?=\S)/i, "");
}

/** Mostly Latin letters, so "セガ・ゲーム VOL.3" doesn't count as Latin because of "VOL". */
function mostlyLatin(s: string): boolean {
  const letters = s.match(/\p{L}/gu) ?? [];
  const latin = s.match(/\p{Script=Latin}/gu) ?? [];
  return latin.length > 0 && latin.length * 2 > letters.length;
}

/** Discogs writes parallel titles as "X = Y". Returns the first part in Latin script, else the whole title. */
export function latinTitle(title: string): string {
  const parts = title.split(/\s+=\s+/);
  return parts.length > 1 ? (parts.find(mostlyLatin) ?? title) : title;
}

const VARIOUS = new Set(["various", "unknown artist", "no artist"]);
export function isVariousName(name: string): boolean {
  return VARIOUS.has(sortKey(stripDisambiguation(name)));
}

// Honorifics dropped before a surname (King Sunny Adé → Adé), but kept when only one word
// would remain, because then they are part of the stage name (Captain Beefheart, Dr. John).
// Deliberately not here: Duke, Count (Duke Ellington and Count Basie file as Ellington, Basie).
const HONORIFICS = new Set([
  "king", "queen", "prince", "princess", "sir", "dame", "lord", "lady", "captain", "capt",
  "dr", "doctor", "professor", "prof", "mr", "mrs", "ms", "miss", "chief", "sister",
  "brother", "reverend", "rev", "pastor", "father", "saint", "sheikh", "maestro", "madame",
]);
// Particles dropped from the filing key (Ludwig van Beethoven → Beethoven, Ludwig).
const PARTICLES = new Set([
  "van", "von", "da", "de", "di", "del", "della", "der", "den", "du", "des", "dos", "das",
  "do", "la", "le", "ten", "ter", "te", "bin", "ibn", "al", "el", "zu", "af", "av", "y",
]);
const SUFFIXES = new Set(["jr", "sr", "ii", "iii", "iv"]);

export interface FilingName {
  /** Comparable key used for ordering, e.g. "ayers roy". */
  key: string;
  /** How a person would read the spine label, e.g. "Ayers, Roy". */
  display: string;
}

/** A band or stage-name phrase files as written, minus a leading "The". */
export function phraseFiling(name: string): FilingName {
  const shown = dropLeadingThe(displayName(name));
  return { key: sortKey(shown), display: shown };
}

/**
 * A person files by surname. Returns the phrase form for one-word names and for honorific
 * stage names (Captain Beefheart), and flags nothing: judgement calls are made by callers.
 */
export function personFiling(name: string): FilingName {
  const shown = displayName(name);
  if (/^the\s/i.test(shown) || /\d/.test(shown)) return phraseFiling(shown);
  let words = shown.split(/\s+/).filter(Boolean);
  const bare = (w: string) => sortKey(w).replace(/\s/g, "");

  while (words.length > 1 && SUFFIXES.has(bare(words[words.length - 1]))) words = words.slice(0, -1);
  words = words.map((w, i) => (i === words.length - 1 ? w.replace(/,$/, "") : w));

  if (words.length <= 1) return phraseFiling(shown);
  if (HONORIFICS.has(bare(words[0]))) {
    if (words.length === 2) return phraseFiling(shown); // honorific is part of the stage name
    words = words.slice(1);
  }

  const surname = words[words.length - 1];
  if (bare(surname).length <= 1) return phraseFiling(shown); // "Chip E." is not "E., Chip"
  const given = words.slice(0, -1);
  const givenForKey = given.filter((w) => !PARTICLES.has(bare(w)));
  return {
    key: sortKey([surname, ...givenForKey].join(" ")),
    display: `${surname}, ${given.join(" ")}`,
  };
}

/** Key for exceptions written by hand ("Hendrix, Jimi", "Lifetime"). */
export function fileAsFiling(fileAs: string): FilingName {
  return { key: sortKey(fileAs), display: fileAs };
}

/** Words two names have in common (ignoring case, accents and initials). */
export function sharedWords(a: string, b: string): string[] {
  const wa = new Set(sortKey(stripDisambiguation(a)).split(" ").filter((w) => w.length > 1));
  return sortKey(stripDisambiguation(b)).split(" ").filter((w) => w.length > 1 && wa.has(w));
}

/** True when the text has Latin letters (so a Discogs real name in kanji isn't compared). */
export function hasLatin(s: string): boolean {
  return /[a-z]/i.test(foldAccents(s));
}

/** True when two person names share first and last word (Richard David James ≈ Richard D. James). */
export function sameNameLoosely(a: string, b: string): boolean {
  const wa = sortKey(stripDisambiguation(a)).split(" ");
  const wb = sortKey(stripDisambiguation(b)).split(" ");
  if (wa.length < 2 || wb.length < 2) return wa.join(" ") === wb.join(" ");
  return wa[0] === wb[0] && wa[wa.length - 1] === wb[wb.length - 1];
}
