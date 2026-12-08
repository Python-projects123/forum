// GET /changelog: what changed on the forum, from the repo's public commit feed
// (github.com/.../commits/main.atom, no API rate limit). Cached 10 minutes.
//   { entries: [{ date, title, points: [...], url }] }
import { SITE_ORIGIN } from "../lib/common.js";

const ATOM = "https://github.com/Python-projects123/forum/commits/main.atom";
const CACHE_KEY = "https://forum-auth.pages.dev/changelog";
const headers = { "Access-Control-Allow-Origin": SITE_ORIGIN, "Content-Type": "application/json" };

const decode = (text) => text
  .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");
const between = (text, open, close) => {
  const start = text.indexOf(open);
  if (start < 0) return "";
  const end = text.indexOf(close, start + open.length);
  return text.slice(start + open.length, end < 0 ? undefined : end);
};

function parse(xml) {
  return xml.split("<entry>").slice(1).map((entry) => {
    const url = (entry.match(/<link[^>]*href="([^"]+)"/) || [])[1] || "";
    const date = between(entry, "<updated>", "</updated>").trim();
    // The content is HTML-escaped twice (a <pre> holding the message), so decode twice.
    const message = decode(decode(between(entry, "<content type=\"html\">", "</content>")))
      .replace(/<\/?pre[^>]*>/g, "").trim();
    const lines = message.split("\n");
    const title = lines[0].trim();
    // Bullet points from the message body; wrapped lines join their bullet. Drop attribution.
    const points = [];
    for (const raw of lines.slice(1)) {
      const line = raw.trim();
      if (!line || /^co-authored-by:/i.test(line)) continue;
      if (line.startsWith("- ")) points.push(line.slice(2));
      else if (points.length && raw.startsWith("  ")) points[points.length - 1] += ` ${line}`;
    }
    return { date, title, points, url };
  }).filter((e) => e.title);
}

export async function onRequestGet({ waitUntil }) {
  const key = new Request(CACHE_KEY);
  const cached = await caches.default.match(key);
  if (cached) return cached;
  try {
    const response = await fetch(ATOM, { headers: { "User-Agent": "forum-auth" } });
    if (!response.ok) throw new Error(`GitHub answered ${response.status}`);
    const out = new Response(JSON.stringify({ entries: parse(await response.text()) }), {
      headers: { ...headers, "Cache-Control": "public, max-age=600" },
    });
    waitUntil(caches.default.put(key, out.clone()));
    return out;
  } catch (error) {
    return new Response(JSON.stringify({ error: `Couldn't load the changelog: ${error.message}` }), { status: 502, headers });
  }
}
