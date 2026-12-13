import { beforeEach, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ bad: new Set<number>(), saved: [] as number[] }));
vi.mock("../lib/store/facts", () => {
  const store = (keep: boolean) => ({ merge: async (m: Map<number, unknown>) => void (keep && h.saved.push(...m.keys())) });
  return {
    artistStore: store(false),
    creditStore: store(false),
    masterStore: store(true),
    composersOf: () => [],
    fetchArtist: vi.fn(),
    fetchRelease: vi.fn(),
    fetchMasterYear: async (id: number) => {
      if (h.bad.has(id)) throw new Error(`Discogs 500 for ${id}`);
      return 1970;
    },
  };
});

import { fill, type State } from "../lib/service";

const run = (masterIds: number[]) =>
  fill(
    { artists: new Map(), masterYears: new Map(), credits: new Map() } as unknown as State,
    { artistIds: [], releaseIds: [], masterIds },
    { deadline: Date.now() + 5000, reserve: 2, saveEvery: 50 },
  );

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  h.bad.clear();
  h.saved.length = 0;
});

it("skips a lookup that fails and carries on", async () => {
  h.bad.add(1);
  expect(await run([1, 2, 3])).toMatchObject({ masters: 2, failed: 1 });
  expect(h.saved).toEqual([2, 3]);
});

it("stops when Discogs is down, keeping what it had", async () => {
  [2, 3, 4, 5, 6].forEach((n) => h.bad.add(n));
  await expect(run([1, 2, 3, 4, 5, 6, 7])).rejects.toThrow("Discogs 500");
  expect(h.saved).toEqual([1]);
});
