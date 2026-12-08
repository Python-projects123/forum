// GET /changelog: what changed on the forum, from the repo's public commit feed
// (no API rate limit). Cached 10 minutes.  { entries: [{ date, title, points: [...], url }] }
import { SITE_ORIGIN } from "../lib/common.js";
import { getChangelog } from "../lib/changelog.js";

const headers = { "Access-Control-Allow-Origin": SITE_ORIGIN, "Content-Type": "application/json" };

export async function onRequestGet({ waitUntil }) {
  try {
    const entries = await getChangelog(waitUntil);
    return new Response(JSON.stringify({ entries }), { headers: { ...headers, "Cache-Control": "public, max-age=600" } });
  } catch (error) {
    return new Response(JSON.stringify({ error: `Couldn't load the changelog: ${error.message}` }), { status: 502, headers });
  }
}
