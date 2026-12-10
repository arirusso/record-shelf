import { createMcpHandler } from "mcp-handler";
import { notFound, secretMatches } from "../../../lib/guard";
import { registerTools } from "../../../lib/tools";

// Background cache filling keeps running after an answer is sent (see lib/service.ts).
export const maxDuration = 300;

const handler = createMcpHandler((server) => registerTools(server), {
  serverInfo: { name: "record-shelf", version: "0.1.0" },
});

/** The endpoint lives at /mcp/<MCP_SECRET>; anything else is a plain 404. */
async function guarded(req: Request, ctx: { params: Promise<{ secret: string }> }) {
  const { secret } = await ctx.params;
  return secretMatches(secret) ? handler(req) : notFound();
}

export { guarded as GET, guarded as POST, guarded as DELETE };
