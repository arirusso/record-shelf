import { createHash, timingSafeEqual } from "node:crypto";

const digest = (s: string) => createHash("sha256").update(s).digest();

/** True when the path segment matches MCP_SECRET (24+ characters). Compared in constant time. */
export function secretMatches(secret: string): boolean {
  const expected = process.env.MCP_SECRET;
  return !!expected && expected.length >= 24 && timingSafeEqual(digest(secret), digest(expected));
}

export const notFound = () => new Response("Not found", { status: 404 });
