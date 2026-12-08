// POST /chat { messages, context } -> server-sent events from the forum's assistant agent.
//
// The assistant works in steps: it can search and read the forum with tools, then answer.
// It can also draft a reply or a new topic, but never posts: a draft goes back to the page
// as a card, and only the visitor's own click (with their own sign-in) posts it.
//
// Events, one per `data:` line:
//   { type: "step", label }          a tool it used ("Searched for “python”")
//   { type: "action", action }        a draft waiting for approval
//   { type: "text", text }            the answer
//   { type: "error", error }
//   [DONE]
import { SITE_ORIGIN, clientIp, cors } from "../lib/common.js";
import { BOARD_SLUGS, getFeed } from "../lib/feed.js";
import { getChangelog } from "../lib/changelog.js";

const MODEL = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";
const SITE = "https://python-projects123.github.io/forum";
const PER_MINUTE = 8;      // questions per visitor per minute
const MAX_STEPS = 5;       // model calls per question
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
const clip = (text, n) => { const t = (text || "").replace(/\s+/g, " ").trim(); return t.length > n ? `${t.slice(0, n)}…` : t; };
const topicLink = (id) => `${SITE}/topic.html?id=${encodeURIComponent(id)}`;
const TAG = /(?:^|[\s(])#([a-z][a-z0-9-]{1,30})(?![a-z0-9-])/gi;
const tagsOf = (text) => [...new Set([...(text || "").matchAll(TAG)].map((m) => m[1].toLowerCase()))];

async function overLimit(ip) {
  const minute = Math.floor(Date.now() / 60000);
  const key = new Request(`https://forum-auth.pages.dev/rate/chat/${encodeURIComponent(ip)}/${minute}`);
  const hit = await caches.default.match(key);
  const count = hit ? Number(await hit.text()) : 0;
  if (count >= PER_MINUTE) return true;
  await caches.default.put(key, new Response(String(count + 1), { headers: { "Cache-Control": "max-age=70" } }));
  return false;
}

// Tools

const fn = (name, description, properties = {}, required = []) =>
  ({ type: "function", function: { name, description, parameters: { type: "object", properties, required } } });
const str = (description) => ({ type: "string", description });

const TOOLS = [
  fn("search_posts", "Search every topic and reply on the forum. Use words, a member's name, or #tag for tagged topics.",
    { query: str("What to look for") }, ["query"]),
  fn("list_topics", "List the most recently active topics, optionally only on one board or with one tag.",
    { board: { type: "string", enum: BOARD_SLUGS, description: "Board slug" }, tag: str("A tag without the #") }),
  fn("read_topic", "Read a topic and all its replies. Use the id from search_posts or list_topics.",
    { topic_id: str("The topic's id") }, ["topic_id"]),
  fn("get_member", "Look up a member: how much they've posted and their latest topics.",
    { login: str("Their GitHub username") }, ["login"]),
  fn("get_changelog", "The latest updates to the forum website itself."),
  fn("draft_reply", "Draft a reply to a topic for the user. It is NOT posted: the user sees it and decides. Only use when the user asks you to reply or write a reply.",
    { topic_id: str("The topic's id"), body: str("The reply, in Markdown, written as the user") }, ["topic_id", "body"]),
  fn("draft_topic", "Draft a new topic for the user. It is NOT posted: the user sees it and decides. Only use when the user asks you to start, post or write a topic.",
    { board: { type: "string", enum: BOARD_SLUGS, description: "Which board" }, title: str("A short title"), body: str("The topic text, in Markdown. Add relevant #tags at the end.") },
    ["board", "title", "body"]),
];

function topicSummary(topic) {
  return { id: topic.id, title: firstLine(topic.text).slice(0, 120), board: topic.board, author: topic.author?.login || "deleted account",
    replies: topic.replyCount || 0, tags: tagsOf(topic.text), posted: topic.createdAt.slice(0, 10), link: topicLink(topic.id) };
}

// Runs one tool. Returns { result, label } for reading tools, or { action, label } for drafts.
async function runTool(name, args, feed, waitUntil) {
  const topics = feed.posts.filter((p) => !p.topic);
  const byId = new Map(feed.posts.map((p) => [p.id, p]));
  switch (name) {
    case "search_posts": {
      const query = String(args.query || "").toLowerCase().trim();
      const terms = query.split(/\s+/).filter(Boolean);
      const hits = feed.posts.filter((post) => {
        const topic = post.topic ? byId.get(post.topic) : post;
        const haystack = `${post.text} ${post.author?.login || ""} ${post.board}`.toLowerCase();
        return terms.length && terms.every((t) => (t.startsWith("#") ? tagsOf(topic?.text).includes(t.slice(1)) : haystack.includes(t)));
      }).slice(0, 8);
      return {
        label: `Searched for “${clip(args.query, 40)}”`,
        result: hits.length ? hits.map((p) => ({
          ...topicSummary(p.topic ? byId.get(p.topic) || p : p),
          match: p.topic ? `reply by ${p.author?.login}: ${clip(p.text, 200)}` : clip(p.text, 200),
        })) : "No posts matched. Try fewer or different words.",
      };
    }
    case "list_topics": {
      const tag = String(args.tag || "").replace(/^#/, "").toLowerCase();
      const found = topics.filter((t) => (!args.board || t.board === args.board) && (!tag || tagsOf(t.text).includes(tag))).slice(0, 10);
      const where = [args.board && `on ${args.board}`, tag && `tagged #${tag}`].filter(Boolean).join(" ");
      return { label: `Listed topics${where ? ` ${where}` : ""}`, result: found.length ? found.map(topicSummary) : "No topics there yet." };
    }
    case "read_topic": {
      const topic = byId.get(String(args.topic_id));
      if (!topic || topic.topic) return { label: "Looked for a topic", result: "No topic has that id. Use search_posts or list_topics to find it." };
      const replies = feed.posts.filter((p) => p.topic === topic.id).reverse().slice(0, 20);
      return {
        label: `Read “${clip(firstLine(topic.text), 40)}”`,
        result: { ...topicSummary(topic), text: clip(topic.text, 1500),
          replies: replies.map((r) => ({ author: r.author?.login || "deleted account", posted: r.createdAt.slice(0, 10), text: clip(r.text, 400) })) },
      };
    }
    case "get_member": {
      const login = String(args.login || "").replace(/^@/, "").toLowerCase();
      const theirs = feed.posts.filter((p) => p.author?.login.toLowerCase() === login);
      if (!theirs.length) return { label: `Looked up ${clip(args.login, 30)}`, result: "Nobody by that name has posted here." };
      return {
        label: `Looked up ${theirs[0].author.login}`,
        result: { login: theirs[0].author.login, topics: theirs.filter((p) => !p.topic).length, replies: theirs.filter((p) => p.topic).length,
          lastPosted: theirs[0].createdAt.slice(0, 10), profile: `${SITE}/user.html?u=${encodeURIComponent(theirs[0].author.login)}`,
          latestTopics: theirs.filter((p) => !p.topic).slice(0, 5).map(topicSummary) },
      };
    }
    case "get_changelog": {
      const entries = await getChangelog(waitUntil);
      return { label: "Checked the changelog", result: entries.slice(0, 8).map((e) => ({ date: e.date.slice(0, 10), change: e.title, details: e.points.slice(0, 4) })) };
    }
    case "draft_reply": {
      const topic = byId.get(String(args.topic_id));
      if (!topic || topic.topic) return { label: "Looked for a topic", result: "No topic has that id. Find it with search_posts first." };
      const body = String(args.body || "").trim().slice(0, 5000);
      if (!body) return { label: "Drafted a reply", result: "The reply was empty." };
      return { label: "Drafted a reply", action: { kind: "reply", topic: topic.id, topicTitle: firstLine(topic.text).slice(0, 120), board: topic.board, body } };
    }
    case "draft_topic": {
      if (!BOARD_SLUGS.includes(args.board)) return { label: "Drafted a topic", result: `Pick one of these boards: ${BOARD_SLUGS.join(", ")}.` };
      const title = firstLine(String(args.title || "")).slice(0, 120);
      const text = String(args.body || "").trim().slice(0, 5000);
      if (!title) return { label: "Drafted a topic", result: "The topic needs a title." };
      return { label: "Drafted a topic", action: { kind: "topic", board: args.board, body: `${title}\n\n${text}`.trim() } };
    }
    default:
      return { label: `Tried ${clip(name, 30)}`, result: "There is no tool by that name." };
  }
}

function systemPrompt(context) {
  const page = context.topicId ? `They're reading the topic with id ${context.topicId}${context.topicTitle ? ` (“${context.topicTitle}”)` : ""}.`
    : context.board ? `They're on the ${context.board} board.` : "They're on the home page or a general page.";
  return [
    "You are the assistant on Boards, a small community forum. You act for the user: use your tools to look things up before answering, instead of guessing.",
    "Be friendly and brief (a few sentences). Plain text; write links as full URLs; no Markdown headings or tables.",
    `Boards:\n${Object.entries(BOARDS).map(([slug, d]) => `- ${slug}: ${d} (${SITE}/board.html?b=${slug})`).join("\n")}`,
    "How it works: people log in with GitHub (Login, top right). A topic's first line is its title. Writing #words tags a topic. Search and Members are in the tabs; the sun/moon button switches light and dark mode.",
    "Drafts: when the user asks you to reply or to post a topic, call draft_reply or draft_topic. Drafts are never posted by you; the user sees a card and approves it. After drafting, tell them in one sentence to check it and press Post. Never claim something was posted.",
    context.login ? `The user is logged in as ${context.login}.` : "The user is not logged in; they'll need to log in before a draft can be posted.",
    `Where the user is: ${page} If they say "this topic", use that id.`,
    "You can't edit, delete, moderate or ban, and you can't see anything outside this forum. Only link topics your tools returned.",
  ].join("\n\n");
}

// Workers AI answers in either its own shape ({ response, tool_calls }) or the OpenAI one.
function parseReply(out) {
  const message = out?.choices?.[0]?.message || {};
  let text = message.content ?? out?.response ?? "";
  if (typeof text !== "string") text = JSON.stringify(text);
  const raw = message.tool_calls || out?.tool_calls || [];
  const args = (a) => { if (typeof a !== "string") return a || {}; try { return JSON.parse(a); } catch { return {}; } };
  let calls = raw.map((c, i) => ({ id: c.id || `call_${Date.now()}_${i}`, name: c.function?.name || c.name, args: args(c.function?.arguments ?? c.arguments) }));
  // Llama sometimes writes the call as JSON text instead of using the tool-calling field.
  if (!calls.length && /^\s*\{[\s\S]*"name"\s*:/.test(text)) {
    try {
      const c = JSON.parse(text.trim());
      if (TOOLS.some((t) => t.function.name === c.name)) {
        calls = [{ id: `call_${Date.now()}`, name: c.name, args: c.parameters || c.arguments || {} }];
        text = "";
      }
    } catch {}
  }
  return { text: text.trim(), calls };
}

export function onRequestOptions() {
  return new Response(null, { status: 204, headers: cors });
}

export async function onRequestPost({ request, env, waitUntil }) {
  if (request.headers.get("Origin") !== SITE_ORIGIN) return json(403, { error: "The assistant only works from the forum." });
  if (!env.AI) return json(503, { error: "The assistant isn't set up yet." });
  if (await overLimit(clientIp(request))) return json(429, { error: "That's a lot of questions at once. Wait a minute and try again." });

  const body = await request.json().catch(() => ({}));
  const history = (Array.isArray(body.messages) ? body.messages : [])
    .filter((m) => (m?.role === "user" || m?.role === "assistant") && typeof m.content === "string" && m.content.trim())
    .slice(-MAX_HISTORY)
    .map((m) => ({ role: m.role, content: m.content.slice(0, MAX_CHARS) }));
  if (!history.length || history.at(-1).role !== "user") return json(400, { error: "Ask something first." });
  const c = body.context && typeof body.context === "object" ? body.context : {};
  const context = {
    login: /^[A-Za-z0-9-]{1,39}$/.test(c.login) ? c.login : null,
    topicId: /^[A-Za-z0-9_=-]{4,100}$/.test(c.topicId) ? c.topicId : null,
    topicTitle: typeof c.topicTitle === "string" ? clip(c.topicTitle, 120) : null,
    board: BOARD_SLUGS.includes(c.board) ? c.board : null,
  };

  const { readable, writable } = new TransformStream();
  const writer = writable.getWriter();
  const encoder = new TextEncoder();
  const send = (event) => writer.write(encoder.encode(`data: ${typeof event === "string" ? event : JSON.stringify(event)}\n\n`));

  const work = (async () => {
    try {
      const feed = await getFeed(env, waitUntil).catch(() => ({ posts: [] }));
      const messages = [{ role: "system", content: systemPrompt(context) }, ...history];
      let drafted = false;
      for (let step = 0; step < MAX_STEPS; step++) {
        const last = step === MAX_STEPS - 1;
        const out = await env.AI.run(MODEL, { messages, ...(last || drafted ? {} : { tools: TOOLS }), max_tokens: 700 });
        const { text, calls } = parseReply(out);
        if (!calls.length) {
          await send({ type: "text", text: text || "I couldn't come up with an answer. Try asking another way." });
          break;
        }
        messages.push({ role: "assistant", content: text, tool_calls: calls.map((call) =>
          ({ id: call.id, type: "function", function: { name: call.name, arguments: JSON.stringify(call.args) } })) });
        for (const call of calls.slice(0, 3)) {
          let done;
          try {
            done = await runTool(call.name, call.args || {}, feed, waitUntil);
          } catch (error) {
            done = { label: `Tried ${call.name}`, result: `That didn't work: ${error.message}` };
          }
          await send({ type: "step", label: done.label });
          if (done.action) {
            drafted = true;
            await send({ type: "action", action: done.action });
            done.result = "The draft is now shown to the user as a card with a Post button. It has NOT been posted.";
          }
          messages.push({ role: "tool", tool_call_id: call.id, name: call.name, content: JSON.stringify(done.result) });
        }
      }
    } catch (error) {
      await send({ type: "error", error: `The assistant couldn't answer: ${error.message}` });
    } finally {
      await send("[DONE]");
      await writer.close();
    }
  })();
  waitUntil(work);

  return new Response(readable, { headers: { ...cors, "Content-Type": "text/event-stream", "Cache-Control": "no-store" } });
}
