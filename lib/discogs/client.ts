// Discogs API client. GET only, on purpose: the personal token has full account access
// (including marketplace selling), and this server must never change anything.

const BASE = "https://api.discogs.com";
const USER_AGENT = "record-shelf/0.1 (+https://github.com/arirusso/record-shelf)";

export class DiscogsError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

/** Thrown when waiting for the rate limit would run past the caller's deadline. */
export class OutOfTime extends Error {}

// Discogs allows 60 authenticated requests per moving minute and reports what's left.
let remaining = 60;
let remainingSeenAt = 0;
export let callsThisInstance = 0;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function rateLimitRemaining(): number {
  // Older readings recover: the window moves, so assume about one request frees up per second.
  const recovered = Math.floor((Date.now() - remainingSeenAt) / 1000);
  return Math.min(60, remaining + recovered);
}

export interface GetOptions {
  /** Epoch ms after which to give up instead of waiting. */
  deadline?: number;
  /** Background work leaves this many requests for answers in progress. */
  reserve?: number;
}

export async function discogsGet<T>(path: string, opts: GetOptions = {}): Promise<T> {
  const token = process.env.DISCOGS_TOKEN;
  if (!token) throw new Error("DISCOGS_TOKEN is not set");
  const reserve = opts.reserve ?? 2;

  for (let attempt = 0; ; attempt++) {
    while (rateLimitRemaining() <= reserve) {
      if (opts.deadline && Date.now() + 1000 > opts.deadline) throw new OutOfTime("rate limit");
      await sleep(1000);
    }
    callsThisInstance++;
    const res = await fetch(BASE + path, {
      method: "GET",
      headers: { Authorization: `Discogs token=${token}`, "User-Agent": USER_AGENT },
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    });
    const left = res.headers.get("x-discogs-ratelimit-remaining");
    if (left !== null) {
      remaining = Number(left);
      remainingSeenAt = Date.now();
    }
    if (res.status === 429 && attempt < 5) {
      remaining = 0;
      remainingSeenAt = Date.now();
      const wait = 2000 * 2 ** attempt;
      if (opts.deadline && Date.now() + wait > opts.deadline) throw new OutOfTime("rate limited");
      await sleep(wait);
      continue;
    }
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      throw new DiscogsError(res.status, `Discogs ${res.status} for ${path}: ${body.slice(0, 200)}`);
    }
    return (await res.json()) as T;
  }
}
