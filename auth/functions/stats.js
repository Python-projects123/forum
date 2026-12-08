// GET /stats?b=general,help  ->  { general: { topics, replies, last }, help: null, ... }
// Reads giscus's public discussion API (it only allows giscus.app in the browser, so the
// helper asks for the site). Cached for a minute so busy pages don't hammer giscus.
import { SITE_ORIGIN } from "../lib/common.js";

const REPO = "Python-projects123/forum";
const CATEGORY = "Announcements";
const SLUG = /^[a-z0-9-]{1,40}$/;
const MAX_BOARDS = 20;

const headers = {
  "Access-Control-Allow-Origin": SITE_ORIGIN,
  "Content-Type": "application/json",
  "Cache-Control": "public, max-age=60",
};

async function boardStats(slug) {
  const url = new URL("https://giscus.app/api/discussions");
  url.search = new URLSearchParams({ repo: REPO, term: `board:${slug}`, category: CATEGORY, strict: "1", number: "0", last: "1" });
  const response = await fetch(url, { headers: { "User-Agent": "forum-auth" } });
  if (!response.ok) return null;
  const discussion = (await response.json()).discussion;
  if (!discussion) return null;
  const latest = discussion.comments?.at(-1);
  const times = [latest?.createdAt, ...(latest?.replies || []).map((r) => r.createdAt)].filter(Boolean).sort();
  return { topics: discussion.totalCommentCount || 0, replies: discussion.totalReplyCount || 0, last: times.at(-1) || null };
}

export async function onRequestGet({ request, waitUntil }) {
  const slugs = [...new Set((new URL(request.url).searchParams.get("b") || "").split(","))]
    .filter((s) => SLUG.test(s)).slice(0, MAX_BOARDS);
  const cacheKey = new Request(`https://forum-auth.pages.dev/stats?b=${slugs.join(",")}`);
  const cached = await caches.default.match(cacheKey);
  if (cached) return cached;

  const results = await Promise.all(slugs.map((slug) => boardStats(slug).catch(() => null)));
  const response = new Response(JSON.stringify(Object.fromEntries(slugs.map((s, i) => [s, results[i]]))), { headers });
  waitUntil(caches.default.put(cacheKey, response.clone()));
  return response;
}
