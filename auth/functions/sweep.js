// GET /sweep?b=<slug>: remove comments by banned accounts from a board. The board page
// calls this when it opens; it runs at most once a minute per board.
import { SITE_ORIGIN } from "../lib/common.js";
import { sweepBoards } from "../lib/app.js";

const headers = { "Access-Control-Allow-Origin": SITE_ORIGIN, "Content-Type": "application/json" };

export async function onRequestGet({ request, env, waitUntil }) {
  const slug = new URL(request.url).searchParams.get("b") || "";
  if (!/^[a-z0-9-]{1,40}$/.test(slug)) return new Response(JSON.stringify({ removed: 0 }), { status: 400, headers });
  // A cached marker as the once-a-minute lock (KV writes are limited on the free plan).
  const lock = new Request(`https://forum-auth.pages.dev/sweep-lock/${slug}`);
  if (await caches.default.match(lock)) return new Response(JSON.stringify({ removed: 0 }), { headers });
  waitUntil(caches.default.put(lock, new Response("1", { headers: { "Cache-Control": "max-age=60" } })));
  const removed = await sweepBoards(env, [slug]).catch(() => 0);
  return new Response(JSON.stringify({ removed }), { headers });
}
