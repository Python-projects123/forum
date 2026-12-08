// POST /chat { messages: [{ role: "user" | "assistant", content }] } -> a streamed answer
// (server-sent events from Workers AI: lines of `data: {"response":"..."}`).
// The assistant knows the boards and the latest topics, so it can point people to them.
import { SITE_ORIGIN, clientIp, cors } from "../lib/common.js";
import { getFeed } from "../lib/feed.js";

const MODEL = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";
const SITE = "https://python-projects123.github.io/forum";
const PER_MINUTE = 8;      // messages per visitor per minute
const MAX_HISTORY = 8;     // earlier messages sent back to the model
const MAX_CHARS = 2000;    // per message

const BOARDS = {
  general: "General: anything that doesn't fit somewhere else",
  help: "Help: ask a question, get an answer",
  showcase: "Showcase: share something you made",
  "off-topic": "Off-topic: games, music, whatever's on your mind",
  "cookie-empire": "Cookie Empire: strategies, progress and ideas for Cookie Empire",
};

const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const firstLine = (text) => (text || "").split("\n").map((l) => l.trim()).find(Boolean) || "Untitled topic";

// A rough per-visitor limit using the edge cache (KV writes are scarce on the free plan).
async function overLimit(ip) {
  const minute = Math.floor(Date.now() / 60000);
  const key = new Request(`https://forum-auth.pages.dev/rate/chat/${encodeURIComponent(ip)}/${minute}`);
  const hit = await caches.default.match(key);
  const count = hit ? Number(await hit.text()) : 0;
  if (count >= PER_MINUTE) return true;
  await caches.default.put(key, new Response(String(count + 1), { headers: { "Cache-Control": "max-age=70" } }));
  return false;
}

function systemPrompt(feed) {
  const topics = feed.posts.filter((p) => !p.topic).slice(0, 30).map((t) =>
    `- "${firstLine(t.text).slice(0, 100)}" in ${t.board}, by ${t.author?.login || "deleted account"}, ` +
    `${t.replyCount || 0} replies: ${SITE}/topic.html?id=${t.id}\n  ${(t.text || "").replace(/\s+/g, " ").slice(0, 200)}`);
  return [
    "You are the helper on Boards, a small community forum. Be friendly, brief (a few sentences) and plain.",
    "You can explain how the forum works, help people find topics, and answer general questions, especially programming ones.",
    "How the forum works: people log in with GitHub (Login, top right). New topics are started in the comment box at the bottom of a board page; the first line of a topic is its title. Replies can be written on a topic's page. Writing #tag words in a topic tags it (for example #python). Search is in the top bar, Members lists everyone who has posted, Changelog lists updates to the site, and the sun/moon button switches light and dark mode.",
    "You cannot post, edit, delete or moderate anything. If someone needs a moderator, tell them to post in General.",
    `Boards:\n${Object.entries(BOARDS).map(([slug, d]) => `- ${d}: ${SITE}/board.html?b=${slug}`).join("\n")}`,
    topics.length ? `Latest topics (only link topics from this list, never invent one):\n${topics.join("\n")}` : "There are no topics yet.",
    "Write links as plain full URLs. Don't use Markdown headings or tables.",
  ].join("\n\n");
}

export function onRequestOptions() {
  return new Response(null, { status: 204, headers: cors });
}

export async function onRequestPost({ request, env, waitUntil }) {
  if (request.headers.get("Origin") !== SITE_ORIGIN) return json(403, { error: "The assistant only works from the forum." });
  if (!env.AI) return json(503, { error: "The assistant isn't set up yet." });
  if (await overLimit(clientIp(request))) return json(429, { error: "That's a lot of questions at once. Wait a minute and try again." });

  const body = await request.json().catch(() => ({}));
  const messages = (Array.isArray(body.messages) ? body.messages : [])
    .filter((m) => (m?.role === "user" || m?.role === "assistant") && typeof m.content === "string" && m.content.trim())
    .slice(-MAX_HISTORY)
    .map((m) => ({ role: m.role, content: m.content.slice(0, MAX_CHARS) }));
  if (!messages.length || messages.at(-1).role !== "user") return json(400, { error: "Ask something first." });

  const feed = await getFeed(env, waitUntil).catch(() => ({ posts: [] }));
  try {
    const stream = await env.AI.run(MODEL, {
      messages: [{ role: "system", content: systemPrompt(feed) }, ...messages],
      stream: true,
      max_tokens: 500,
    });
    return new Response(stream, { headers: { ...cors, "Content-Type": "text/event-stream", "Cache-Control": "no-store" } });
  } catch (error) {
    return json(502, { error: `The assistant couldn't answer: ${error.message}` });
  }
}
