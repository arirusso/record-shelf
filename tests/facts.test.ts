import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  durable: new Map<string, { value: any; etag: string }>(),
  cache: new Map<string, any>(),
  configured: true,
  readFails: false,
  beforeWrite: undefined as undefined | (() => void),
  version: 0,
}));

vi.mock("../lib/store/durable", () => ({
  durableConfigured: () => h.configured,
  durableRead: async (key: string) => {
    if (h.readFails) throw new Error("blob down");
    return structuredClone(h.durable.get(key) ?? null);
  },
  durableWrite: async (key: string, value: unknown, version: string | null) => {
    h.beforeWrite?.();
    h.beforeWrite = undefined;
    if (version !== "overwrite" && (h.durable.get(key)?.etag ?? null) !== version) return false;
    h.durable.set(key, { value: structuredClone(value), etag: `v${++h.version}` });
    return true;
  },
}));
vi.mock("../lib/store/cache", () => ({
  DAY: 86400,
  cacheGet: async (key: string) => structuredClone(h.cache.get(key) ?? null),
  cacheSet: async (key: string, value: unknown) => void h.cache.set(key, structuredClone(value)),
}));

import { FactStore } from "../lib/store/facts";
import { healthOf, type Kind } from "../lib/store/health";

const ids = (m: Map<number, unknown>) => [...m.keys()].sort((a, b) => a - b);
const stored = () => Object.keys(h.durable.get("k")?.value.entries ?? {}).map(Number);

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  h.durable.clear();
  h.cache.clear();
  h.configured = true;
  h.readFails = false;
  h.beforeWrite = undefined;
});

describe("FactStore", () => {
  it("survives the runtime cache being emptied", async () => {
    await new FactStore<number>("k").merge(new Map([[1, 1969], [2, 1972]]));
    h.cache.clear();
    expect(ids(await new FactStore<number>("k").load())).toEqual([1, 2]);
  });

  it("starts the durable copy from what the cache already has", async () => {
    h.cache.set("k", { entries: { 1: 1969 } });
    expect(ids(await new FactStore<number>("k").load())).toEqual([1]);
    expect(stored()).toEqual([1]);
  });

  it("keeps another instance's work when both write at once", async () => {
    await new FactStore<number>("k").merge(new Map([[1, 1]]));
    h.beforeWrite = () => h.durable.set("k", { value: { entries: { 1: 1, 2: 2 } }, etag: "other" });
    await new FactStore<number>("k").merge(new Map([[3, 3]]));
    expect(stored()).toEqual([1, 2, 3]);
  });

  it("never overwrites the durable copy when it can't be read", async () => {
    await new FactStore<number>("k").merge(new Map([[1, 1], [2, 2]]));
    h.readFails = true;
    const store = new FactStore<number>("k");
    await store.merge(new Map([[3, 3]]));
    expect(stored()).toEqual([1, 2]);
    expect(ids(await store.load())).toEqual([1, 2, 3]); // from the runtime cache
    expect(store.status()).toMatchObject({ source: "runtime cache", problem: expect.stringContaining("blob down") });
  });

  it("works from the runtime cache alone, and dates a fresh start", async () => {
    h.configured = false;
    const store = new FactStore<number>("k");
    await store.load();
    await store.merge(new Map([[1, 1]]));
    expect(h.durable.size).toBe(0);
    expect(store.status()).toMatchObject({ entries: 1, source: "runtime cache" });
    expect(store.status().startedEmptyAt).toBeTruthy();
  });
});

describe("healthOf", () => {
  const kind = (needed: number, missing: number, more: Partial<Kind> = {}): Kind => ({ needed, missing, source: "durable", ...more });

  it("calls an emptied store cold", () => {
    const r = healthOf({ artists: kind(646, 646), originalYears: kind(839, 839), classicalCredits: kind(43, 43) });
    expect(r.state).toBe("cold");
    expect(r.warnings.join(" ")).toMatch(/lost.*wrong letter/);
  });

  it("is clean when everything is loaded and durable", () => {
    const r = healthOf({ artists: kind(646, 0), originalYears: kind(839, 0), classicalCredits: kind(0, 0) });
    expect(r).toMatchObject({ state: "complete", warnings: [] });
  });

  it("warns that a complete cache can still be dropped", () => {
    const more = { source: "runtime cache" as const };
    const r = healthOf({ artists: kind(646, 0, more), originalYears: kind(839, 0, more), classicalCredits: kind(43, 0, more) });
    expect(r.state).toBe("complete");
    expect(r.warnings).toHaveLength(1);
  });
});
