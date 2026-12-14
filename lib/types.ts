export interface Format {
  name: string;
  qty: number;
  descriptions: string[];
  text?: string;
}

export interface CreditedArtist {
  id: number;
  name: string;
  anv?: string;
  join?: string;
}

/** One copy in the Discogs collection, trimmed to what filing needs. */
export interface CollectionItem {
  instanceId: number;
  releaseId: number;
  masterId: number | null;
  title: string;
  /** Pressing year from Discogs (0 when unknown). */
  year: number;
  formats: Format[];
  artists: CreditedArtist[];
  genres: string[];
  dateAdded: string;
  /** Discogs collection folder (1 = Uncategorized). */
  folderId?: number;
}

export interface NamedRef {
  id: number;
  name: string;
}

/** What Discogs says about an artist, trimmed. */
export interface ArtistFacts {
  id: number;
  name: string;
  kind: "person" | "group" | "unknown";
  realname?: string;
  aliases: NamedRef[];
  members: NamedRef[];
}

export interface ReleaseCredits {
  composers: NamedRef[];
}

export interface Exceptions {
  /** Keyed by Discogs artist ID. */
  artists: Record<string, ArtistException>;
  /** Keyed by Discogs release ID. */
  releases: Record<string, ReleaseException>;
}

export interface ArtistException {
  name: string;
  /** File under this phrase, e.g. "Lifetime" or "Hendrix, Jimi". */
  fileAs?: string;
  /** File together with this artist ID (Band of Gypsys → Jimi Hendrix). */
  fileWith?: number;
  /** Person (files by surname) or group (files as written), when Discogs doesn't say or is wrong. */
  kind?: "person" | "group";
  why?: string;
}

export interface ReleaseException {
  title: string;
  fileAs?: string;
  fileWith?: number;
  section?: Section;
  /** Original (or recording) year, used only when Discogs has none. */
  year?: number;
  /** Sort by this instead of the Discogs title, e.g. "House Music Vol. II". */
  sortTitle?: string;
  why?: string;
}

/** main = LPs, 10", 12"; sevens = 7" run; separate = the set-apart folder (friends & self), all formats. */
export type Section = "main" | "sevens" | "separate";
export const SECTION_ORDER: Section[] = ["main", "sevens", "separate"];

/** Everything the filing rules read. Missing facts make results provisional, never wrong silently. */
export interface FilingInput {
  items: CollectionItem[];
  artists: Map<number, ArtistFacts>;
  masterYears: Map<number, number>;
  credits: Map<number, ReleaseCredits>;
  exceptions: Exceptions;
  row2StartReleaseId?: number | null;
  /** Records in this Discogs folder form the separate section. */
  separateFolderId?: number | null;
}

export interface Identity {
  key: string;
  display: string;
  /** Why it files there, in plain words. */
  rule: string;
  /** Set when Discogs data is still missing, so the place may change. */
  provisional?: string;
  /** Set when the rule made a judgement call worth confirming. */
  review?: string;
  /**
   * Set on a solo project name filed with the person (Model 500 → Atkins): where it files
   * instead if the collector owns only this one of the person's names.
   */
  ownName?: Identity;
}

export interface ShelfEntry {
  item: CollectionItem;
  section: Section;
  /** Position within the section, from 0. */
  position: number;
  identity: Identity;
  /** Year used for ordering within the artist. */
  year: number;
  yearSource: "master" | "pressing" | "exception" | "unknown";
  /** Credited artists as shown on Discogs, e.g. "Roy Ayers Ubiquity". */
  credited: string;
  provisional: string[];
  review: string[];
  row?: 1 | 2;
}
