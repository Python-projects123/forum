// GET /feed: every board's topics and replies in one list, for recent posts, topic pages,
// search, members and profiles. Read as the forum's GitHub App, cached a minute.
//   { boards: { slug: { topics, replies, url } }, posts: [{ id, board, topic, author, ... }] }
// `topic` is null for a topic and the topic's id for a reply. ?fresh=1 rebuilds the cache.
import { SITE_ORIGIN } from "../lib/common.js";
import { getFeed } from "../lib/feed.js";

const headers = { "Access-Control-Allow-Origin": SITE_ORIGIN, "Content-Type": "application/json" };

export async function onRequestGet({ request, env, waitUntil }) {
  try {
    const feed = await getFeed(env, waitUntil, { fresh: new URL(request.url).searchParams.has("fresh") });
    return new Response(JSON.stringify(feed), { headers: { ...headers, "Cache-Control": "public, max-age=60" } });
  } catch (error) {
    return new Response(JSON.stringify({ error: error.message }), { status: 502, headers });
  }
}
