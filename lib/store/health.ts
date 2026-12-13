// Says plainly how much of the Discogs data is there, so an emptied cache can't pass for a healthy one.

export interface Kind {
  /** How many the collection needs, and how many of those aren't loaded. */
  needed: number;
  missing: number;
  startedEmptyAt?: string;
  source: "durable" | "runtime cache";
  problem?: string;
}

export interface Health {
  state: "complete" | "filling" | "cold";
  storage: string;
  /** When the newest of the stores was started from nothing. */
  startedEmptyAt?: string;
  warnings: string[];
}

export function healthOf(kinds: Record<"artists" | "originalYears" | "classicalCredits", Kind>): Health {
  const all = Object.values(kinds);
  const missing = all.reduce((n, k) => n + k.missing, 0);
  const cold = Object.entries(kinds).filter(([, k]) => k.needed > 0 && k.missing / k.needed > 0.5);
  const state = !missing ? "complete" : cold.length ? "cold" : "filling";
  const durable = all.every((k) => k.source === "durable");
  const startedEmptyAt = all.flatMap((k) => k.startedEmptyAt ?? []).sort().at(-1);

  const warnings: string[] = [];
  if (cold.length) {
    const parts = cold.map(([name, k]) => `${name} (${k.missing} of ${k.needed} missing)`);
    warnings.push(`Mostly empty: ${parts.join(", ")}. Either this is the first fill, or the stored data was lost. The order isn't reliable yet.`);
  }
  if (kinds.artists.missing) {
    warnings.push(`${kinds.artists.missing} artists aren't loaded, so their records may be under the wrong letter.`);
  }
  warnings.push(...new Set(all.flatMap((k) => k.problem ?? [])));
  if (!durable) warnings.push("Not in durable storage: Vercel can drop this data at any time, and refilling takes about 30 minutes.");
  return {
    state,
    storage: durable ? "durable (Vercel Blob)" : "runtime cache only",
    ...(startedEmptyAt ? { startedEmptyAt } : {}),
    warnings,
  };
}
