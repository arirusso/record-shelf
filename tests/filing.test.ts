// Unit tests built from the examples in rules.md. Artist IDs are synthetic except where the
// exceptions file refers to a real Discogs ID.

import { describe, expect, it } from "vitest";
import { artistIdentity } from "../lib/filing/identity";
import { dropLeadingArticle, latinTitle, personFiling, phraseFiling, sortKey, transliterate } from "../lib/filing/normalize";
import { buildShelf, neighbours, sectionOf } from "../lib/filing/shelf";
import type { ArtistFacts, CollectionItem, Exceptions, FilingInput, Format } from "../lib/types";
import seedExceptions from "../data/exceptions.json";

const LP: Format = { name: "Vinyl", qty: 1, descriptions: ["LP", "Album"] };
const SEVEN: Format = { name: "Vinyl", qty: 1, descriptions: ['7"', "45 RPM", "Single"] };
const TWELVE: Format = { name: "Vinyl", qty: 1, descriptions: ['12"', "33 ⅓ RPM", "EP"] };
const TEST_PRESSING: Format = { name: "Vinyl", qty: 1, descriptions: ['12"', "Test Pressing"] };
const TEN: Format = { name: "Vinyl", qty: 1, descriptions: ['10"', "Album"] };
const CD: Format = { name: "CD", qty: 1, descriptions: ["Album"] };

const person = (id: number, name: string, extra: Partial<ArtistFacts> = {}): ArtistFacts => ({
  id, name, kind: "person", aliases: [], members: [], ...extra,
});
const group = (id: number, name: string, members: [number, string][] = []): ArtistFacts => ({
  id, name, kind: "group", aliases: [], members: members.map(([mid, mname]) => ({ id: mid, name: mname })),
});

let nextId = 1;
function item(artists: ([number, string] | [number, string, string])[], title: string, opts: Partial<CollectionItem> = {}): CollectionItem {
  const id = nextId++;
  return {
    instanceId: id, releaseId: 1000 + id, masterId: null, title, year: 2000,
    formats: [LP], genres: ["Jazz"], dateAdded: "2024-01-01T00:00:00-08:00",
    artists: artists.map(([aid, name, join]) => ({ id: aid, name, join: join ?? "" })),
    ...opts,
  };
}

const FACTS: ArtistFacts[] = [
  person(1, "Roy Ayers"),
  group(2, "Roy Ayers Ubiquity", [[1, "Roy Ayers"], [3, "Harry Whitaker"]]),
  person(10, "Juan Atkins", { realname: "Juan Atkins", aliases: [{ id: 11, name: "Model 500" }] }),
  person(11, "Model 500", { realname: "Juan Atkins", aliases: [{ id: 10, name: "Juan Atkins" }, { id: 13, name: "Infiniti" }] }),
  group(12, "Cybotron", [[10, "Juan Atkins"], [14, "Richard Davis (3)"]]),
  person(20, "John Coltrane"),
  group(21, "The John Coltrane Quartet", [[20, "John Coltrane"], [22, "McCoy Tyner"]]),
  person(30, "Jimi Hendrix"),
  group(31, "The Jimi Hendrix Experience", [[30, "Jimi Hendrix"], [32, "Noel Redding"]]),
  group(33, "Band Of Gypsys", [[30, "Jimi Hendrix"], [34, "Buddy Miles"]]),
  person(40, "Jeff Lorber"),
  group(41, "The Jeff Lorber Fusion", [[40, "Jeff Lorber"]]),
  group(298013, "The Tony Williams Lifetime", [[50, "Tony Williams"], [51, "Larry Young"]]),
  person(50, "Tony Williams"),
  person(119009, "Captain Beefheart", { realname: "Don Van Vliet", aliases: [{ id: 60, name: "Don Van Vliet" }] }),
  group(61, "Captain Beefheart & His Magic Band", [[119009, "Captain Beefheart"], [62, "Zoot Horn Rollo"]]),
  person(70, "King Sunny Adé", { realname: "Sunday Adeniyi" }),
  group(71, "The Cramps", [[72, "Lux Interior"]]),
  person(80, "Ludwig van Beethoven"),
  person(81, "Johann Sebastian Bach"),
  person(90, "Sun Ra", { realname: "Herman Poole Blount" }),
  person(91, "Prince (2)"),
  { id: 92, name: "Velvet Moon", kind: "unknown", aliases: [], members: [] },
  person(93, "David Bowie", { realname: "David Robert Jones", aliases: [{ id: 94, name: "David Robert Jones" }] }),
  person(95, "Alice Coltrane", { realname: "Alice Coltrane née Alice McLeod", aliases: [{ id: 96, name: "Alice McLeod" }] }),
  person(97, "Aphex Twin", { realname: "Richard David James", aliases: [{ id: 98, name: "Richard D. James" }] }),
  person(99, "The Untouchables", { realname: "Carl Kenneth Gonzalez" }),
  group(100, "Admiral Dele Abiodun & His Top Hitters Band"),
  { id: 102, name: "Ben Blohowiak", kind: "unknown", aliases: [], members: [] },
  { id: 103, name: "Big Gold Belt", kind: "unknown", aliases: [], members: [] },
  group(104, "Molly Hatchet", [[105, "Danny Joe Brown"]]),
  { id: 106, name: "Laura Example (2)", kind: "unknown", aliases: [], members: [] },
  group(107, "Black Sabbath"),
  group(108, "Blonde Redhead"),
  { id: 101, name: "Prince Nico Mbarga And His Rocafil Jazz", kind: "unknown", aliases: [], members: [] },
];

const exceptions: Exceptions = {
  ...(seedExceptions as Exceptions),
  artists: { ...(seedExceptions as Exceptions).artists, "33": { name: "Band Of Gypsys", fileWith: 30, why: "Band of Gypsys files with Hendrix" } },
};

function input(items: CollectionItem[], extra: Partial<FilingInput> = {}): FilingInput {
  return {
    items,
    artists: new Map(FACTS.map((f) => [f.id, f])),
    masterYears: new Map(),
    credits: new Map(),
    exceptions,
    ...extra,
  };
}
const ctx = input([]);
const fileOf = (id: number) => artistIdentity(id, FACTS.find((f) => f.id === id)!.name, ctx);

describe("names", () => {
  it("ignores a leading The", () => expect(phraseFiling("The Cramps").key).toBe("cramps"));
  it("strips Discogs disambiguation", () => expect(personFiling("Prince (2)").key).toBe("prince"));
  it("normalises accents", () => expect(sortKey("Adé")).toBe("ade"));
  it("files people by surname", () => expect(personFiling("Roy Ayers")).toEqual({ key: "ayers roy", display: "Ayers, Roy" }));
  it("drops particles", () => expect(personFiling("Ludwig van Beethoven").key).toBe("beethoven ludwig"));
  it("drops Jr.", () => expect(personFiling("Grover Washington, Jr.").key).toBe("washington grover"));
  it("drops an honorific before a full name", () => expect(personFiling("King Sunny Adé").key).toBe("ade sunny"));
  it("keeps an honorific that is part of a stage name", () => expect(personFiling("Captain Beefheart").key).toBe("captain beefheart"));
  it("keeps Dr. John at D", () => expect(personFiling("Dr. John").key).toBe("dr john"));
  it("never treats an initial as a surname", () => expect(personFiling("Chip E.").key).toBe("chip e"));
  it("transliterates Cyrillic", () => {
    expect(transliterate("Иосиф Уссер")).toBe("Iosif Usser");
    expect(personFiling("Иосиф Уссер").key).toBe("usser iosif");
  });
});

describe("titles", () => {
  it("drops a leading article only when something follows it", () => {
    expect(["The Jasmine Isle", "A Day", "An Evening", "Acid Tracks", "Anthology", "A"].map(dropLeadingArticle))
      .toEqual(["Jasmine Isle", "Day", "Evening", "Acid Tracks", "Anthology", "A"]);
  });
  it("uses the Latin-script part of a parallel title, whichever side it's on", () => {
    expect(latinTitle("セガ・ゲーム・ミュージック VOL.3 = Sega Game Music Vol.3")).toBe("Sega Game Music Vol.3");
    expect(latinTitle("Music For Nine Post Cards = ナイン・ポストカード")).toBe("Music For Nine Post Cards");
    expect(latinTitle("Das Klavierwerk = The Piano Music")).toBe("Das Klavierwerk");
  });
  it("leaves other titles alone", () => {
    expect(latinTitle("E=MC²")).toBe("E=MC²");
    expect(latinTitle("ゲーム = ミュージック")).toBe("ゲーム = ミュージック");
  });
});

describe("exceptions on file", () => {
  // The real IDs and names from data/exceptions.json, with Discogs facts for the artists they point at.
  const real = input([], {
    artists: new Map([
      group(41, "Autechre"), group(12209, "Ministry"), group(219389, "Wipers"), group(239092, "Dead Kennedys"),
      person(10360, "Klaus Schulze"), person(28795, "Prince"),
    ].map((f) => [f.id, f])),
  });
  it.each([
    [49, "Gescom", "autechre"],
    [35044, "Pailhead", "ministry"],
    [257166, "Greg Sage", "wipers"],
    [18791, "Richard Wahnfried", "schulze klaus"],
    [96774, "Prince And The Revolution", "prince"],
    [293267, "The Witch Trials", "dead kennedys"],
    [1516830, "Matrix Metals", "mehran sam"],
    [1827418, "Wingdings", "mehran sam"],
    [1970001, "Джазовый Ансамбль Игоря Бриля", "bril igor"],
    [60566, "A Bitch Named Johanna", "bitch named johanna"],
    [3130, "Nitro Deluxe", "nitro deluxe"],
  ])("%i %s → %s", (id, name, key) => expect(artistIdentity(id, name, real).key).toBe(key));

  it.each([
    [24597749, "khruangbin"],
    [2493094, "sakamoto ryuichi"],
    [1193216, "ives charles"],
    [3848871, "usser iosif"],
    [7386053, "lansky paul"],
  ])("release %i → %s", (releaseId, key) => {
    const [e] = buildShelf(input([item([[1, "Roy Ayers"]], "x", { releaseId, genres: ["Classical"] })]));
    expect(e.identity.key).toBe(key);
    expect(e.provisional).toEqual([]);
  });
});

describe("artists", () => {
  it("Roy Ayers → Ayers", () => expect(fileOf(1).key).toBe("ayers roy"));
  it("The Cramps → C", () => expect(fileOf(71).key).toBe("cramps"));
  it("King Sunny Adé → A", () => expect(fileOf(70).key).toBe("ade sunny"));
  it("Captain Beefheart → C (exception)", () => expect(fileOf(119009).key).toBe("captain beefheart"));
  it("a solo project knows the person it belongs to: Model 500 → Atkins", () => {
    const id = fileOf(11);
    expect(id.key).toBe("atkins juan");
    expect(id.ownName?.key).toBe("model 500");
  });
  it("group Cybotron keeps its own name", () => expect(fileOf(12).key).toBe("cybotron"));
  it("John Coltrane Quartet → Coltrane", () => expect(fileOf(21).key).toBe("coltrane john"));
  it("Roy Ayers Ubiquity → Ayers", () => expect(fileOf(2).key).toBe("ayers roy"));
  it("Jimi Hendrix Experience → Hendrix", () => expect(fileOf(31).key).toBe("hendrix jimi"));
  it("Band of Gypsys → Hendrix (exception)", () => expect(fileOf(33).key).toBe("hendrix jimi"));
  it("Jeff Lorber Fusion → Lorber", () => expect(fileOf(41).key).toBe("lorber jeff"));
  it("Tony Williams Lifetime → Lifetime (exception)", () => expect(fileOf(298013).key).toBe("lifetime"));
  it("Captain Beefheart & His Magic Band → C", () => expect(fileOf(61).key).toBe("captain beefheart"));
  it("flags a likely stage name", () => expect(fileOf(90).review).toMatch(/stage name\?/));
  it("a project name knows the real name: Aphex Twin → James", () => expect(fileOf(97).key).toBe("james richard d"));
  it("a name sharing a word with the real name stays: David Bowie → Bowie", () => expect(fileOf(93).key).toBe("bowie david"));
  it("a married name stays: Alice Coltrane → Coltrane", () => expect(fileOf(95).key).toBe("coltrane alice"));
  it("a person named The … is never inverted", () => expect(fileOf(99).key).toBe("untouchables"));
  it("a name with a number is never inverted", () => expect(personFiling("Phase 2").key).toBe("phase 2"));
  it("an exception can say an artist is a person when Discogs doesn't", () => {
    const withKind = input([], {
      exceptions: { ...exceptions, artists: { ...exceptions.artists, "92": { name: "Velvet Moon", kind: "person" } } },
    });
    expect(artistIdentity(92, "Velvet Moon", withKind).key).toBe("moon velvet");
    expect(artistIdentity(92, "Velvet Moon", withKind).review).toBeUndefined();
  });
  it("leader band from the name when Discogs lists no members", () => {
    expect(fileOf(100).key).toBe("abiodun admiral dele");
    expect(fileOf(101).key).toBe("mbarga nico");
  });
  it("unknown kind files as written and asks for review", () => {
    const id = fileOf(92);
    expect(id.key).toBe("velvet moon");
    expect(id.review).toBeTruthy();
  });
  it("unknown kind with a personal-looking name files by surname and stays on the review list", () => {
    expect(fileOf(102)).toMatchObject({ key: "blohowiak ben", display: "Blohowiak, Ben" });
    expect(fileOf(102).review).toMatch(/treated as a person: name looks personal/);
  });
  it("a personal-looking name with a Discogs suffix files by surname", () =>
    expect(fileOf(106)).toMatchObject({ key: "example laura", display: "Example, Laura" }));
  it("Big Gold Belt stays as written, with nothing to review", () => {
    expect(fileOf(103)).toMatchObject({ key: "big gold belt", display: "Big Gold Belt", rule: "filed as written" });
    expect(fileOf(103).review).toBeUndefined();
  });
  it("a group whose first word is a given name stays as written: Molly Hatchet", () => {
    expect(fileOf(104)).toMatchObject({ key: "molly hatchet", display: "Molly Hatchet" });
    expect(fileOf(104).review).toBeUndefined();
  });
  it.each(["J. Smith", "Ben Lee Smith", "Mary-Ann Smith", "Ben Smith-Jones", "Ben Trio", "Ben"])(
    "doesn't guess that %s is a person",
    (name) => {
      const ctx = input([], { artists: new Map([[900, { id: 900, name, kind: "unknown", aliases: [], members: [] }]]) });
      expect(artistIdentity(900, name, ctx).display).toBe(name);
    },
  );
  it.each([
    ["Klaus Example", true], // two words, given name not on the list
    ["Mary-Ann Smith", true],
    ["Ben Lee Smith", true], // longer, but starts with a given name
    ["Big Gold Belt", false],
    ["Seven Red Paper Boats", false],
  ])("asks for review only when the name could be a person's: %s → %s", (name, flagged) => {
    const ctx = input([], { artists: new Map([[900, { id: 900, name, kind: "unknown", aliases: [], members: [] }]]) });
    expect(artistIdentity(900, name, ctx)).toMatchObject({ display: name, rule: "filed as written" });
    expect(Boolean(artistIdentity(900, name, ctx).review)).toBe(flagged);
  });
  it("an exception overrides the personal-name guess", () => {
    const file = (ex: { kind?: "group"; fileAs?: string }) =>
      artistIdentity(102, "Ben Blohowiak", input([], {
        exceptions: { ...exceptions, artists: { "102": { name: "Ben Blohowiak", ...ex } } },
      }));
    expect(file({ kind: "group" }).key).toBe("ben blohowiak");
    expect(file({ kind: "group" }).review).toBeUndefined();
    expect(file({ fileAs: "Silver Panthers" }).key).toBe("silver panthers");
  });
  it("is provisional when the artist hasn't been looked up", () => {
    const id = artistIdentity(999, "The Unknowns", ctx);
    expect(id.key).toBe("unknowns");
    expect(id.provisional).toBeTruthy();
  });
});

describe("formats", () => {
  it("7\"s get their own run", () => expect(sectionOf(item([[1, "Roy Ayers"]], "x", { formats: [SEVEN] }))).toBe("sevens"));
  it("a box of 7\"s is in the 7\" run", () =>
    expect(sectionOf(item([[1, "Roy Ayers"]], "x", { formats: [{ name: "Box Set", qty: 1, descriptions: [] }, { ...SEVEN, qty: 5 }] }))).toBe("sevens"));
  it("10\"s mix with LPs", () => expect(sectionOf(item([[1, "Roy Ayers"]], "x", { formats: [TEN] }))).toBe("main"));
  it("12\" singles mix with LPs", () => expect(sectionOf(item([[1, "Roy Ayers"]], "x", { formats: [TWELVE] }))).toBe("main"));
  it("LP + bonus 7\" stays with LPs", () => expect(sectionOf(item([[1, "Roy Ayers"]], "x", { formats: [LP, SEVEN] }))).toBe("main"));
  it("records in the separate folder form their own section, 7\"s included", () => {
    const cfg = { exceptions, separateFolderId: 7 };
    expect(sectionOf(item([[1, "Roy Ayers"]], "x", { folderId: 7 }), cfg)).toBe("separate");
    expect(sectionOf(item([[1, "Roy Ayers"]], "x", { folderId: 7, formats: [SEVEN] }), cfg)).toBe("separate");
    expect(sectionOf(item([[1, "Roy Ayers"]], "x", { folderId: 1 }), cfg)).toBe("main");
  });
  it("has no separate section until a folder is configured", () =>
    expect(sectionOf(item([[1, "Roy Ayers"]], "x", { folderId: 7 }), { exceptions })).toBe("main"));
  it("non-vinyl is left out", () => {
    const shelf = buildShelf(input([item([[1, "Roy Ayers"]], "CD only", { formats: [CD] }), item([[1, "Roy Ayers"]], "LP")]));
    expect(shelf.map((e) => e.item.title)).toEqual(["LP"]);
  });
});

describe("shelf order", () => {
  it("orders by filing name, then original year, then title", () => {
    const shelf = buildShelf(input(
      [
        item([[71, "The Cramps"]], "Songs The Lord Taught Us", { year: 1980 }),
        item([[2, "Roy Ayers Ubiquity"]], "Everybody Loves The Sunshine", { year: 2015, masterId: 500 }),
        item([[1, "Roy Ayers"]], "Virgo Vibes", { year: 1967 }),
        item([[1, "Roy Ayers"]], "Mystic Voyage", { year: 1975 }),
        item([[1, "Roy Ayers"]], "A Tear To A Smile", { year: 1975 }),
        item([[12, "Cybotron"]], "Enter", { year: 1983 }),
      ],
      { masterYears: new Map([[500, 1976]]) },
    ));
    expect(shelf.map((e) => e.item.title)).toEqual([
      "Virgo Vibes", "A Tear To A Smile", "Mystic Voyage", "Everybody Loves The Sunshine",
      "Songs The Lord Taught Us", "Enter",
    ]);
    const sunshine = shelf.find((e) => e.item.title.startsWith("Everybody"))!;
    expect(sunshine.year).toBe(1976);
    expect(sunshine.yearSource).toBe("master");
  });

  it("shelves Ben Blohowiak between Black Sabbath and Blonde Redhead, on row 1", () => {
    const shelf = buildShelf(input([
      item([[108, "Blonde Redhead"]], "La Mia Vita Violenta"),
      item([[102, "Ben Blohowiak"]], "The Silver Panthers Of Luna"),
      item([[71, "The Cramps"]], "Row 2 starts here", { releaseId: 5 }),
      item([[107, "Black Sabbath"]], "Born Again"),
    ], { row2StartReleaseId: 5 }));
    expect(shelf.map((e) => e.identity.display)).toEqual(["Black Sabbath", "Blohowiak, Ben", "Blonde Redhead", "Cramps"]);
    expect(shelf[1]).toMatchObject({ section: "main", row: 1 });
  });
  it("uses the pressing year, marked provisional, until the master year is loaded", () => {
    const [e] = buildShelf(input([item([[1, "Roy Ayers"]], "Ubiquity", { year: 2015, masterId: 7 })]));
    expect(e.yearSource).toBe("pressing");
    expect(e.provisional).toContain("original year not loaded yet");
  });

  it("files Various, Unknown Artist and No Artist together at V by title", () => {
    const shelf = buildShelf(input([
      item([[194, "Various"]], "Zulu Jive", { year: 1970 }),
      item([[355, "Unknown Artist"]], "Afro Funk", { year: 1990 }),
      item([[118760, "No Artist"]], "Mood Music", { year: 1960 }),
      item([[1, "Roy Ayers"]], "Lifeline", { year: 1977 }),
    ]));
    expect(shelf.map((e) => e.item.title)).toEqual(["Lifeline", "Afro Funk", "Mood Music", "Zulu Jive"]);
    expect(shelf[1].identity.display).toBe("Various");
  });

  it("sorts Sound Of Chicago ⠒ House Music ⠒ Vol. II at H in Various (exception on file)", () => {
    const various: [number, string][] = [[194, "Various"]];
    const shelf = buildShelf(input([
      item(various, "Street Sounds U.K. Electro"),
      item(various, "Sound Of Chicago ⠒ House Music ⠒ Vol. II", { releaseId: 55878 }),
      item(various, "Golden Rain"),
      item(various, "Manhunter"),
    ]));
    expect(shelf.map((e) => e.item.title.slice(0, 8))).toEqual(["Golden R", "Sound Of", "Manhunte", "Street S"]);
  });

  it("sorts the Melodiya frequency test record at F in Various by its English title (exception on file)", () => {
    const noArtist: [number, string][] = [[118760, "No Artist"]];
    const various: [number, string][] = [[194, "Various"]];
    const shelf = buildShelf(input([
      item(various, "Golden Rain"),
      item(noArtist, "Для снятия частотных характеристик / Для снятия приведенных частотных характеристик", { releaseId: 39452216 }),
      item(various, "Computer Music"),
      item(noArtist, "Dragsters And Competition Cars In Action!"),
      item(various, "Flute Music Of The Andes"),
    ]));
    expect(shelf.map((e) => e.item.title.slice(0, 8))).toEqual(["Computer", "Dragster", "Flute Mu", "Для снят", "Golden R"]);
  });

  it("sorts Various by title without the article, by the Latin part, or by the title on file", () => {
    const various: [number, string][] = [[194, "Various"]];
    const house = item(various, "The House Music Vol. 2 Album");
    const shelf = buildShelf(input([
      item(various, "Street Sounds"),
      item(various, "セガ・ゲーム・ミュージック VOL.3 = Sega Game Music Vol.3"),
      item(various, "Manhunter"),
      item(various, "The Jasmine Isle"),
      item(various, "Zulu Jive"),
      house,
    ], { exceptions: { artists: {}, releases: { [house.releaseId]: { title: house.title, sortTitle: "Trax House" } } } }));
    expect(shelf.map((e) => e.item.title.slice(0, 11))).toEqual([
      "The Jasmine", "Manhunter", "セガ・ゲーム・ミュージ", "Street Soun", "The House M", "Zulu Jive",
    ]);
  });

  it("keeps articles when titles break a tie within an artist", () => {
    const shelf = buildShelf(input(["The Bells", "Crossing"].map((t) => item([[1, "Roy Ayers"]], t))));
    expect(shelf.map((e) => e.item.title)).toEqual(["Crossing", "The Bells"]);
  });

  describe("copies of the same record", () => {
    const order = (items: CollectionItem[], extra: Partial<FilingInput> = {}) =>
      buildShelf(input(items, extra)).map((e) => e.item.releaseId);
    const copy = (releaseId: number, format: Format, opts: Partial<CollectionItem> = {}, title = "Scraped & Buttered") =>
      item([[1, "Roy Ayers"]], title, { releaseId, formats: [format], ...opts });

    it.each([[10, 20], [20, 10]])("files a test pressing first, whatever the release IDs (test %i, regular %i)", (test, regular) => {
      const same = { masterId: 7 };
      const extra = { masterYears: new Map([[7, 2012]]) };
      expect(order([copy(regular, TWELVE, same), copy(test, TEST_PRESSING, same)], extra)).toEqual([test, regular]);
      expect(order([copy(test, TEST_PRESSING, same), copy(regular, TWELVE, same)], extra)).toEqual([test, regular]);
    });
    it("orders other copies by release ID, as before", () => {
      expect(order([copy(20, TWELVE), copy(10, TWELVE)])).toEqual([10, 20]);
      expect(order([copy(20, TEST_PRESSING), copy(10, TEST_PRESSING)])).toEqual([10, 20]);
    });
    it("still sorts a test pressing of a different title by title", () =>
      expect(order([copy(10, TEST_PRESSING, {}, "Zebra"), copy(20, TWELVE, {}, "Apple")])).toEqual([20, 10]));
    it("still sorts a test pressing from a later year by year", () =>
      expect(order([copy(10, TEST_PRESSING, { year: 2013 }), copy(20, TWELVE, { year: 2012 })])).toEqual([20, 10]));
    it("needs the same year at Various too", () => {
      const various = (releaseId: number, format: Format, year: number) =>
        item([[194, "Various"]], "Sampler", { releaseId, formats: [format], year });
      expect(order([various(10, TWELVE, 2001), various(20, TEST_PRESSING, 2001)])).toEqual([20, 10]);
      expect(order([various(10, TWELVE, 2001), various(20, TEST_PRESSING, 2002), various(30, TWELVE, 2002)])).toEqual([10, 20, 30]);
    });
  });
  it("uses the year on file only when Discogs has none", () => {
    const none = item([[1, "Roy Ayers"]], "No year", { year: 0, masterId: 800 });
    const dated = item([[1, "Roy Ayers"]], "Dated", { year: 1972 });
    const later = item([[1, "Roy Ayers"]], "Later", { year: 1980 });
    const year = (title: string) => ({ title, year: 1975 });
    const onFile = { artists: {}, releases: { [none.releaseId]: year("No year"), [dated.releaseId]: year("Dated") } };
    const shelf = (masterYear: number) =>
      buildShelf(input([later, none, dated], { exceptions: onFile, masterYears: new Map([[800, masterYear]]) }))
        .map((e) => [e.item.title, e.year, e.yearSource]);
    expect(shelf(0)).toEqual([["Dated", 1972, "pressing"], ["No year", 1975, "exception"], ["Later", 1980, "pressing"]]);
    expect(shelf(1990)[2]).toEqual(["No year", 1990, "master"]);
  });

  it("files a collaboration under the artist owned most", () => {
    const shelf = buildShelf(input([
      item([[1, "Roy Ayers", "&"], [40, "Jeff Lorber"]], "Collab"),
      item([[40, "Jeff Lorber"]], "Solo 1"),
      item([[41, "The Jeff Lorber Fusion"]], "Fusion 1"),
    ]));
    expect(shelf.find((e) => e.item.title === "Collab")!.identity.key).toBe("lorber jeff");
  });

  it("files a tied collaboration under the first named", () => {
    const shelf = buildShelf(input([
      item([[1, "Roy Ayers", "&"], [40, "Jeff Lorber"]], "Collab"),
      item([[1, "Roy Ayers"]], "Ayers solo"),
      item([[40, "Jeff Lorber"]], "Lorber solo"),
    ]));
    const collab = shelf.find((e) => e.item.title === "Collab")!;
    expect(collab.identity.key).toBe("ayers roy");
    expect(collab.identity.rule).toMatch(/tie/);
  });

  it("files classical by composer, mixed composers by the one owned most", () => {
    const classical = { genres: ["Classical"] };
    const sym = item([[900, "Berliner Philharmoniker"]], "Symphony No. 9", classical);
    const mixed = item([[901, "Glenn Gould"]], "Bach & Beethoven", classical);
    const bach = item([[901, "Glenn Gould"]], "Goldberg Variations", classical);
    const bach2 = item([[901, "Glenn Gould"]], "Partitas", classical);
    const shelf = buildShelf(input([sym, mixed, bach, bach2], {
      credits: new Map([
        [sym.releaseId, { composers: [{ id: 80, name: "Ludwig van Beethoven" }] }],
        [mixed.releaseId, { composers: [{ id: 80, name: "Ludwig van Beethoven" }, { id: 81, name: "Johann Sebastian Bach" }] }],
        [bach.releaseId, { composers: [{ id: 81, name: "Johann Sebastian Bach" }] }],
        [bach2.releaseId, { composers: [{ id: 81, name: "Johann Sebastian Bach" }] }],
      ]),
    }));
    expect(shelf.find((e) => e.item === sym)!.identity.key).toBe("beethoven ludwig");
    expect(shelf.find((e) => e.item === mixed)!.identity.key).toBe("bach johann sebastian");
  });

  it("marks classical records provisional until composer credits load", () => {
    const [e] = buildShelf(input([item([[900, "Berliner Philharmoniker"]], "Symphony", { genres: ["Classical"] })]));
    expect(e.provisional).toContain("composer credits not loaded yet");
  });

  it("files a solo project with the person only when the collector has 2+ of their names", () => {
    const alone = buildShelf(input([item([[97, "Aphex Twin"]], "Selected Ambient Works")]));
    expect(alone[0].identity.key).toBe("aphex twin");
    const together = buildShelf(input([
      item([[11, "Model 500"]], "Night Drive"),
      item([[10, "Juan Atkins"]], "Wax Trax"),
    ]));
    expect(together.map((e) => e.identity.key)).toEqual(["atkins juan", "atkins juan"]);
    expect(together[0].identity.rule).toMatch(/2 of their names/);
  });

  it("shelves the separate section after the other runs, numbered on its own", () => {
    const shelf = buildShelf(input([
      item([[71, "The Cramps"]], "Gift", { folderId: 7 }),
      item([[1, "Roy Ayers"]], "Single", { formats: [SEVEN] }),
      item([[40, "Jeff Lorber"]], "LP"),
    ], { separateFolderId: 7 }));
    expect(shelf.map((e) => [e.section, e.position, e.item.title])).toEqual([
      ["main", 0, "LP"], ["sevens", 0, "Single"], ["separate", 0, "Gift"],
    ]);
  });

  it("leaves the separate section out of \"owns the most of\"", () => {
    const items = [
      item([[1, "Roy Ayers"]], "Solo"),
      item([[71, "The Cramps"]], "Gift 1", { folderId: 7 }),
      item([[71, "The Cramps"]], "Gift 2", { folderId: 7 }),
      item([[1, "Roy Ayers", "&"], [71, "The Cramps"]], "Together"),
    ];
    const together = (extra: Partial<FilingInput>) =>
      buildShelf(input(items, extra)).find((e) => e.item.title === "Together")!.identity.key;
    expect(together({})).toBe("cramps");
    expect(together({ separateFolderId: 7 })).toBe("ayers roy");
  });

  it("gives neighbours, skipping records that are in the pile", () => {
    const shelf = buildShelf(input(["A", "B", "C", "D"].map((t) => item([[1, "Roy Ayers"]], t))));
    const [a, b, c, d] = shelf;
    expect(neighbours(shelf, b)).toEqual({ before: a, after: c });
    expect(neighbours(shelf, b, new Set([b, c]))).toEqual({ before: a, after: d });
  });

  it("estimates the row from the first record of row 2", () => {
    const items = ["A", "B", "C"].map((t) => item([[1, "Roy Ayers"]], t));
    const shelf = buildShelf(input(items, { row2StartReleaseId: items[1].releaseId }));
    expect(shelf.map((e) => e.row)).toEqual([1, 2, 2]);
  });

  it("is unaffected by a big influx: order is recomputed, never stored", () => {
    const base = ["A", "M", "Z"].map((t) => item([[1, "Roy Ayers"]], t));
    const influx = Array.from({ length: 100 }, (_, i) => item([[71, "The Cramps"]], `Cramps ${i}`));
    const shelf = buildShelf(input([...influx, ...base]));
    expect(shelf.filter((e) => e.identity.key === "ayers roy").map((e) => e.item.title)).toEqual(["A", "M", "Z"]);
  });
});
