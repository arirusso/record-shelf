// The collection, cached and checked against Discogs with two cheap calls: if the newest
// "date added", the item count and every folder's count all match, the cached copy is current.
// (Folder counts catch records moved between folders, which change neither of the others.)

import type { CollectionItem } from "../types";
import { discogsGet } from "../discogs/client";
import { cacheGet, cacheSet, DAY } from "./cache";

export const USERNAME = process.env.DISCOGS_USERNAME ?? "";
const KEY = "collection";
const CHECK_EVERY_MS = 30_000;

export interface Folder {
  id: number;
  name: string;
  count: number;
}

export interface CollectionSnapshot {
  count: number;
  newestAdded: string;
  folders: Folder[];
  fetchedAt: string;
  items: CollectionItem[];
}

interface RawPage {
  pagination: { pages: number; items: number };
  releases: RawRelease[];
}
interface RawRelease {
  id: number;
  instance_id: number;
  folder_id: number;
  date_added: string;
  basic_information: {
    id: number;
    master_id: number;
    title: string;
    year: number;
    formats: { name: string; qty: string; descriptions?: string[]; text?: string }[];
    artists: { id: number; name: string; anv?: string; join?: string }[];
    genres?: string[];
  };
}

function trim(r: RawRelease): CollectionItem {
  const b = r.basic_information;
  return {
    instanceId: r.instance_id,
    releaseId: b.id,
    masterId: b.master_id || null,
    title: b.title,
    year: b.year || 0,
    formats: b.formats.map((f) => ({
      name: f.name,
      qty: Number(f.qty) || 1,
      descriptions: f.descriptions ?? [],
      ...(f.text ? { text: f.text } : {}),
    })),
    artists: b.artists.map((a) => ({
      id: a.id,
      name: a.name,
      ...(a.anv ? { anv: a.anv } : {}),
      ...(a.join ? { join: a.join } : {}),
    })),
    genres: b.genres ?? [],
    dateAdded: r.date_added,
    folderId: r.folder_id,
  };
}

const base = `/users/${encodeURIComponent(USERNAME)}/collection/folders/0/releases`;
let lastCheckedAt = 0;

async function getFolders(deadline?: number): Promise<Folder[]> {
  const res = await discogsGet<{ folders: Folder[] }>(
    `/users/${encodeURIComponent(USERNAME)}/collection/folders`,
    { deadline },
  );
  return res.folders.map((f) => ({ id: f.id, name: f.name, count: f.count })).sort((a, b) => a.id - b.id);
}

const sameFolders = (a: Folder[] | undefined, b: Folder[]) =>
  !!a && a.length === b.length && a.every((f, i) => f.id === b[i].id && f.name === b[i].name && f.count === b[i].count);

async function downloadAll(folders: Folder[], deadline?: number): Promise<CollectionSnapshot> {
  const first = await discogsGet<RawPage>(`${base}?per_page=100&page=1`, { deadline });
  const pages = [first];
  const rest = Array.from({ length: first.pagination.pages - 1 }, (_, i) => i + 2);
  for (let i = 0; i < rest.length; i += 3) {
    pages.push(
      ...(await Promise.all(
        rest.slice(i, i + 3).map((p) => discogsGet<RawPage>(`${base}?per_page=100&page=${p}`, { deadline })),
      )),
    );
  }
  const items = pages.flatMap((p) => p.releases.map(trim));
  const newestAdded = items.reduce((m, it) => (it.dateAdded > m ? it.dateAdded : m), "");
  return { count: first.pagination.items, newestAdded, folders, fetchedAt: new Date().toISOString(), items };
}

export async function getCollection(deadline?: number): Promise<{ snapshot: CollectionSnapshot; note?: string }> {
  if (!USERNAME) throw new Error("DISCOGS_USERNAME is not set");
  const cached = await cacheGet<CollectionSnapshot>(KEY, 10 * 60_000);
  if (cached && Date.now() - lastCheckedAt < CHECK_EVERY_MS) return { snapshot: cached };

  let folders: Folder[];
  try {
    const [head, current] = await Promise.all([
      discogsGet<RawPage>(`${base}?per_page=1&page=1&sort=added&sort_order=desc`, { deadline }),
      getFolders(deadline),
    ]);
    lastCheckedAt = Date.now();
    folders = current;
    const count = head.pagination.items;
    const newest = head.releases[0]?.date_added ?? "";
    if (cached && cached.count === count && cached.newestAdded === newest && sameFolders(cached.folders, folders)) {
      return { snapshot: cached };
    }
  } catch (err) {
    if (cached) return { snapshot: cached, note: `couldn't check Discogs for changes (${(err as Error).message})` };
    throw err;
  }

  const snapshot = await downloadAll(folders, deadline);
  await cacheSet(KEY, snapshot, 30 * DAY, 10 * 60_000);
  return { snapshot, note: cached ? "collection changed on Discogs; reloaded" : undefined };
}
