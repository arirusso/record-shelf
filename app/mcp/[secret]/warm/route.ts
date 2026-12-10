import { notFound, secretMatches } from "../../../../lib/guard";
import { loadState, warmInBackground } from "../../../../lib/service";

// Each warm-up run fits in one function invocation, then calls this route to start the next.
export const maxDuration = 300;

export async function POST(_req: Request, ctx: { params: Promise<{ secret: string }> }) {
  const { secret } = await ctx.params;
  if (!secretMatches(secret)) return notFound();
  const state = await loadState(Date.now() + 25_000);
  return Response.json({ warming: warmInBackground(state) }, { status: 202 });
}
