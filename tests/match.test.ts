// Close-match suggestions, for misspelled or misheard names.

import { describe, expect, it } from "vitest";
import { buildShelf } from "../lib/filing/shelf";
import { confidentSuggestion, loose, search, similarity, suggest } from "../lib/match";
import type { ArtistFacts, CollectionItem } from "../lib/types";

const group = (id: number, name: string): ArtistFacts => ({ id, name, kind: "group", aliases: [], members: [] });
const person = (id: number, name: string): ArtistFacts => ({ id, name, kind: "person", aliases: [], members: [] });

let next = 1;
const item = (artistId: number, artist: string, title: string): CollectionItem => ({
  instanceId: next, releaseId: 5000 + next++, masterId: null, title, year: 2000,
  formats: [{ name: "Vinyl", qty: 1, descriptions: ["LP"] }], genres: ["Rock"],
  dateAdded: "2024-01-01T00:00:00-08:00", artists: [{ id: artistId, name: artist }],
});

const facts = [group(1, "The For Carnation"), group(2, "Formula 6"), person(3, "Frank Zappa"), group(4, "Gosub")];
const artists = new Map(facts.map((f) => [f.id, f]));
const shelf = buildShelf({
  items: [
    item(1, "The For Carnation", "The For Carnation"),
    item(2, "Formula 6", "All Nite (I Don't Care)"),
    item(3, "Frank Zappa", "Frank Zappa Meets The Mothers Of Prevention"),
    item(4, "Gosub", "Watchers From The Black Universe"),
  ],
  artists,
  masterYears: new Map(),
  credits: new Map(),
  exceptions: { artists: {}, releases: {} },
});

describe("close matches", () => {
  it("folds sound-alikes and plurals", () => {
    expect(loose("Four Carnations")).toBe(loose("The For Carnation"));
    expect(loose("All Nite")).toBe(loose("all night"));
  });

  it("scores similar spellings high and unrelated ones low", () => {
    expect(similarity(loose("Gosubb"), loose("Gosub"))).toBeGreaterThan(0.85);
    expect(similarity(loose("Gosub"), loose("Frank Zappa"))).toBeLessThan(0.3);
  });

  it("finds nothing directly for a misheard name, then suggests the right one", () => {
    expect(search(shelf, artists, "Four Carnations")).toEqual([]);
    const s = suggest(shelf, "Four Carnations");
    expect(s[0].text).toBe("The For Carnation");
    expect(s[0].kind).toBe("artist");
    expect(confidentSuggestion(s)?.text).toBe("The For Carnation");
  });

  it("suggests from titles too", () => {
    expect(suggest(shelf, "Watchers From The Black Universes")[0].text).toBe("Watchers From The Black Universe");
  });

  it("doesn't assume when nothing is close", () => {
    const s = suggest(shelf, "Madonna");
    expect(confidentSuggestion(s)).toBeUndefined();
  });
});
