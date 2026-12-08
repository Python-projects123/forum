// Forum pages built from the helper's /feed: recent posts (home), the topic list on a
// board, topic pages, search, members and profiles. One request, cached a minute.

const feedRequest = { promise: null };

function loadFeed({ fresh = false } = {}) {
  if (!feedRequest.promise || fresh) {
    feedRequest.promise = fetch(`${AUTH_URL}/feed${fresh ? "?fresh=1" : ""}`, fresh ? { cache: "no-store" } : {})
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("The forum didn't answer."))))
      .catch((error) => {
        feedRequest.promise = null; // don't keep a failure: the next try asks again
        throw error.message === "The forum didn't answer." ? error : new Error("Couldn't reach the forum. Check your connection.");
      });
  }
  return feedRequest.promise;
}

// Small helpers

function h(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key === "onClick") node.addEventListener("click", value);
    else if (key in node) node[key] = value;
    else node.setAttribute(key, value);
  }
  node.append(...children.flat().filter((c) => c !== null && c !== undefined && c !== false));
  return node;
}

const relative = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
function ago(iso) {
  const seconds = (new Date(iso) - Date.now()) / 1000;
  for (const [unit, size] of [["year", 31536000], ["month", 2592000], ["week", 604800], ["day", 86400], ["hour", 3600], ["minute", 60]]) {
    if (Math.abs(seconds) >= size) return relative.format(Math.round(seconds / size), unit);
  }
  return "just now";
}
const fullDate = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" });
const time = (iso) => h("time", { dateTime: iso, title: fullDate.format(new Date(iso)) }, ago(iso));

const boardName = (slug) => BOARDS.find((b) => b.slug === slug)?.name || slug;
const plural = (n, one, many) => `${n.toLocaleString("en")} ${n === 1 ? one : many}`;
const topicUrl = (post) => `topic.html?id=${encodeURIComponent(post.topic || post.id)}${post.topic ? `#${post.id}` : ""}`;
const userUrl = (login) => `user.html?u=${encodeURIComponent(login)}`;

// A topic's title is its first line, like the subject line of a message.
function firstLine(text) {
  return (text || "").split("\n").map((line) => line.trim()).find(Boolean) || "";
}
function titleOf(post) {
  const line = firstLine(post.text);
  if (!line) return "Untitled topic";
  return line.length > 90 ? `${line.slice(0, 88).trimEnd()}…` : line;
}

// Tags: #words in a topic (letters first, so #123 issue links don't count).
const TAG = /(?:^|[\s(])#([a-z][a-z0-9-]{1,30})(?![a-z0-9-])/gi;
function tagsOf(post) {
  return [...new Set([...(post?.text || "").matchAll(TAG)].map((m) => m[1].toLowerCase()))];
}
const tagUrl = (tag) => `search.html?q=${encodeURIComponent(`#${tag}`)}`;
function tagList(tags) {
  if (!tags.length) return null;
  return h("span", { className: "tags" }, tags.map((tag) => h("a", { className: "tag", href: tagUrl(tag) }, `#${tag}`)));
}

function avatar(user, size = 20) {
  const img = h("img", { className: "avatar", alt: "", width: size, height: size, loading: "lazy" });
  if (user?.avatar) img.src = `${user.avatar}${user.avatar.includes("?") ? "&" : "?"}s=${size * 2}`;
  return img;
}

function authorLink(user) {
  return user ? h("a", { className: "author", href: userUrl(user.login) }, user.login) : h("span", { className: "author" }, "deleted account");
}

// Grey placeholder rows while something loads (same markup as in the pages).
function skeleton() {
  return h("ul", { className: "skeleton", role: "status" },
    h("li", {}, h("span", { className: "visually-hidden" }, "Loading"), h("i"), h("i")),
    h("li", {}, h("i"), h("i")), h("li", {}, h("i"), h("i")));
}

// A message in place of a list: empty, not found, or an error with a way to try again.
function status(container, message, retry) {
  container.replaceChildren(h("p", { className: "meta empty-state", role: retry ? "alert" : null }, message,
    retry && h("button", { type: "button", className: "manage", onClick: () => {
      container.replaceChildren(skeleton());
      retry(container);
    } }, "Try again")));
}

// One row in a list of posts: who, where, when, then the title and a preview.
function postRow(post, feed, { showBoard = true, showAuthor = true } = {}) {
  const topic = post.topic ? feed.posts.find((p) => p.id === post.topic) : post;
  const title = post.topic ? `Re: ${topic ? titleOf(topic) : "a topic"}` : titleOf(post);
  const preview = post.topic ? (post.text || "").trim() : (post.text || "").split("\n").slice(1).join(" ").trim();
  return h("li", { className: "post-row" },
    h("p", { className: "post-row-meta meta" },
      showAuthor && avatar(post.author), showAuthor && authorLink(post.author),
      showBoard && h("span", {}, showAuthor ? " in " : "In ", h("a", { href: `board.html?b=${encodeURIComponent(post.board)}` }, boardName(post.board))),
      h("span", {}, " · "), time(post.createdAt)),
    h("a", { className: "post-row-title", href: topicUrl(post) }, title),
    preview && h("p", { className: "post-row-preview meta" }, preview));
}

function postList(posts, feed, options) {
  return h("ul", { className: "post-list" }, posts.map((post) => postRow(post, feed, options)));
}

// Home: recent posts

async function renderRecent(container) {
  try {
    const feed = await loadFeed();
    if (!feed.posts.length) return status(container, "Nothing posted yet. Open a board and start the first topic.");
    container.replaceChildren(postList(feed.posts.slice(0, 8), feed));
  } catch (error) {
    status(container, error.message, renderRecent);
  }
}

// Board page: the topic list

async function renderTopicIndex(container, slug, { limit = Infinity } = {}) {
  try {
    const feed = await loadFeed();
    const topics = feed.posts.filter((p) => (!slug || p.board === slug) && !p.topic);
    if (!topics.length) {
      return status(container, slug ? "No topics yet. Start one in the box below." : "Nothing posted yet. Pick a board above and start the first topic.");
    }
    const lastActivity = (topic) => feed.posts
      .filter((p) => p.id === topic.id || p.topic === topic.id)
      .reduce((latest, p) => (p.createdAt > latest.createdAt ? p : latest), topic);
    const rows = topics
      .map((topic) => ({ topic, last: lastActivity(topic) }))
      .sort((a, b) => b.last.createdAt.localeCompare(a.last.createdAt))
      .slice(0, limit);
    container.replaceChildren(h("ul", { className: "topic-index" },
      h("li", { className: "topic-index-head", "aria-hidden": "true" }, h("span", {}, "Topic"), h("span", {}, "Replies"), h("span", {}, "Last post")),
      rows.map(({ topic, last }) => h("li", {},
        h("span", { className: "topic-cell" },
          h("a", { className: "post-row-title", href: topicUrl(topic) }, titleOf(topic)),
          h("span", { className: "meta" }, "by ", authorLink(topic.author),
            !slug && h("span", {}, " in ", h("a", { href: `board.html?b=${encodeURIComponent(topic.board)}` }, boardName(topic.board)))),
          tagList(tagsOf(topic))),
        h("span", { className: "stat replies" }, String(topic.replyCount ?? 0), h("span", { className: "unit" }, topic.replyCount === 1 ? " reply" : " replies")),
        h("span", { className: "stat last" }, time(last.createdAt), last.author && h("span", { className: "by" }, " by ", last.author.login))))));
  } catch (error) {
    status(container, error.message, (el) => renderTopicIndex(el, slug));
  }
}

// Home: the most used tags, linking to their topics.
async function renderPopularTags(container) {
  try {
    const feed = await loadFeed();
    const counts = new Map();
    for (const topic of feed.posts.filter((p) => !p.topic)) {
      for (const tag of tagsOf(topic)) counts.set(tag, (counts.get(tag) || 0) + 1);
    }
    const top = [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 12);
    if (!top.length) {
      container.replaceChildren(h("p", { className: "meta tags-hint" }, "Tag your topics by writing #words in them, like #python."));
      return;
    }
    container.replaceChildren(h("span", { className: "tags" },
      top.map(([tag, n]) => h("a", { className: "tag", href: tagUrl(tag) }, `#${tag}`, h("span", { className: "tag-count" }, ` ${n}`)))));
  } catch {
    container.replaceChildren();
  }
}

// Changelog page: what changed on the site, newest first, grouped by day.
async function renderChangelog(container) {
  try {
    const response = await fetch(`${AUTH_URL}/changelog`);
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || "The changelog didn't load.");
    if (!data.entries.length) return status(container, "No changes yet.");
    const day = new Intl.DateTimeFormat("en", { dateStyle: "long" });
    const groups = new Map();
    for (const entry of data.entries) {
      const key = day.format(new Date(entry.date));
      groups.set(key, [...(groups.get(key) || []), entry]);
    }
    container.replaceChildren(...[...groups].map(([date, entries]) => h("section", { className: "change-day" },
      h("h2", { className: "label" }, date),
      h("ul", { className: "change-list" }, entries.map((entry) => h("li", {},
        h("p", { className: "change-title" }, entry.title),
        entry.points.length ? h("ul", { className: "change-points" }, entry.points.map((point) => h("li", {}, point))) : null,
        h("a", { className: "meta change-link", href: entry.url, target: "_blank", rel: "noopener" }, "View the change on GitHub")))))));
  } catch (error) {
    status(container, error.message, renderChangelog);
  }
}

// Topic page

function postArticle(post, { isTopic, title }) {
  const body = h("div", { className: "post-body" });
  body.innerHTML = post.html; // GitHub's sanitised HTML, the same the comment box shows
  // The first line is already the page title, so don't repeat it.
  if (isTopic) {
    const first = body.firstElementChild;
    if (first && first.tagName === "P" && first.textContent.trim() === firstLine(post.text)) first.remove();
  }
  for (const link of body.querySelectorAll("a[href]")) {
    link.target = "_blank";
    link.rel = "noopener noreferrer nofollow";
  }
  return h("article", { className: "post", id: post.id },
    h("header", { className: "post-head" },
      avatar(post.author, 24), authorLink(post.author),
      post.author?.login.toLowerCase() === ADMIN_LOGIN.toLowerCase() && h("span", { className: "badge" }, "Owner"),
      h("span", { className: "meta" }, time(post.createdAt), post.editedAt && " · edited")),
    body.childNodes.length ? body : null,
    h("footer", { className: "post-foot meta" },
      post.reactions ? h("span", {}, plural(post.reactions, "reaction", "reactions")) : null,
      h("a", { href: post.url, target: "_blank", rel: "noopener" }, "View on GitHub")));
}

async function renderTopic(container) {
  const id = new URLSearchParams(location.search).get("id");
  const crumbs = document.getElementById("topic-board");
  try {
    const feed = await loadFeed({ fresh: Boolean(sessionStorage.getItem("forum_posted")) });
    sessionStorage.removeItem("forum_posted");
    const topic = feed.posts.find((p) => p.id === id && !p.topic);
    if (!topic) {
      document.title = `Topic not found · ${SITE_NAME}`;
      document.getElementById("topic-title").textContent = "Topic not found";
      return status(container, "It may have been deleted. Go back to the boards to find another.");
    }
    const title = titleOf(topic);
    const replies = feed.posts.filter((p) => p.topic === id).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    document.title = `${title} · ${SITE_NAME}`;
    document.querySelector('meta[name="description"]')?.setAttribute("content", (topic.text || "").slice(0, 160));
    crumbs.href = `board.html?b=${encodeURIComponent(topic.board)}`;
    crumbs.textContent = `← ${boardName(topic.board)}`;
    document.getElementById("topic-title").textContent = title;
    document.getElementById("topic-meta").replaceChildren(
      "Started by ", authorLink(topic.author), " · ", time(topic.createdAt), " · ", plural(replies.length, "reply", "replies"),
      tagList(tagsOf(topic)));
    if (typeof boardTabs !== "undefined") boardTabs.markTab(`board:${topic.board}`);

    container.replaceChildren(
      postArticle(topic, { isTopic: true, title }),
      replies.length ? h("p", { className: "label replies-label" }, plural(replies.length, "reply", "replies")) : null,
      ...replies.map((reply) => postArticle(reply, { isTopic: false })),
      replyBox(topic));

    // Jump to a reply linked from elsewhere (topic.html?id=...#reply-id).
    if (location.hash) document.getElementById(decodeURIComponent(location.hash.slice(1)))?.scrollIntoView();
  } catch (error) {
    status(container, error.message, renderTopic);
  }
}

function replyBox(topic) {
  const token = localStorage.getItem("forum_token");
  if (!token) {
    return h("div", { className: "reply-box" },
      h("p", { className: "meta" }, "Log in to reply."),
      h("button", { type: "button", className: "login", onClick: () => forumAuth.signIn() }, "Login"));
  }
  const area = h("textarea", { rows: 5, placeholder: "Write a reply. Markdown works.", "aria-label": "Your reply" });
  const note = h("p", { className: "mine-notice", role: "status" });
  const send = h("button", { type: "button", className: "primary" }, "Post reply");
  const draftKey = `forum_draft:${topic.id}`;
  area.value = localStorage.getItem(draftKey) || "";
  area.addEventListener("input", () => localStorage.setItem(draftKey, area.value));

  async function post() {
    if (!area.value.trim()) return area.focus();
    send.disabled = true;
    note.textContent = "Posting…";
    try {
      const response = await fetch(`${AUTH_URL}/comments/reply`, {
        method: "POST",
        headers: { Authorization: `bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ topic: topic.id, body: area.value }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || `couldn't post (${response.status})`);
      localStorage.removeItem(draftKey);
      sessionStorage.setItem("forum_posted", "1");
      location.hash = data.id;
      location.reload();
    } catch (error) {
      note.textContent = `That didn't work: ${error.message}`;
      send.disabled = false;
    }
  }
  send.addEventListener("click", post);
  area.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) { event.preventDefault(); post(); }
  });
  const box = h("div", { className: "reply-box" },
    h("p", { className: "label" }, "Your reply"),
    area,
    h("div", { className: "mine-actions" }, send, h("span", {}, "Ctrl+Enter posts")),
    note);
  if (typeof addToolbar === "function") addToolbar(area);
  return box;
}

// Search

function snippet(text, terms) {
  const lower = text.toLowerCase();
  const at = Math.max(0, Math.min(...terms.map((t) => lower.indexOf(t)).filter((i) => i >= 0)) - 40);
  const piece = `${at > 0 ? "…" : ""}${text.slice(at, at + 180).replace(/\s+/g, " ")}${at + 180 < text.length ? "…" : ""}`;
  // Mark the matches with text nodes, never HTML.
  const pattern = new RegExp(`(${terms.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`, "gi");
  return piece.split(pattern).map((part, i) => (i % 2 ? h("mark", {}, part) : part));
}

async function renderSearch(container) {
  const input = document.getElementById("search-input");
  const summary = document.getElementById("search-summary");
  input.value = new URLSearchParams(location.search).get("q") || "";
  let feed;
  try {
    feed = await loadFeed();
  } catch (error) {
    return status(container, error.message, renderSearch);
  }

  function run() {
    const query = input.value.trim();
    history.replaceState(null, "", query ? `?q=${encodeURIComponent(query)}` : location.pathname);
    const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
    if (!terms.length) {
      summary.textContent = `Search ${plural(feed.posts.length, "post", "posts")} by text, author or board.`;
      return container.replaceChildren();
    }
    const byId = new Map(feed.posts.map((p) => [p.id, p]));
    const results = feed.posts.filter((post) => {
      const haystack = `${post.text} ${post.author?.login || ""} ${boardName(post.board)}`.toLowerCase();
      const tags = tagsOf(post.topic ? byId.get(post.topic) : post);
      // "#python" means the tag; other words are searched in the text, author and board.
      return terms.every((t) => (t.startsWith("#") && t.length > 1 ? tags.includes(t.slice(1)) : haystack.includes(t)));
    });
    summary.textContent = results.length ? plural(results.length, "result", "results") : `Nothing matches "${query}".`;
    container.replaceChildren(h("ul", { className: "post-list" }, results.slice(0, 50).map((post) => {
      const row = postRow(post, feed);
      row.querySelector(".post-row-preview")?.replaceChildren(...snippet(post.text || "", terms));
      return row;
    })));
  }
  let timer;
  input.addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(run, 120); });
  run();
  input.focus();
}

// Members and profiles

function members(feed) {
  const people = new Map();
  for (const post of feed.posts) {
    if (!post.author) continue;
    const key = post.author.login.toLowerCase();
    const person = people.get(key) || { ...post.author, posts: 0, topics: 0, first: post.createdAt, last: post.createdAt };
    person.posts += 1;
    if (!post.topic) person.topics += 1;
    if (post.createdAt < person.first) person.first = post.createdAt;
    if (post.createdAt > person.last) person.last = post.createdAt;
    people.set(key, person);
  }
  return [...people.values()];
}

async function renderMembers(container) {
  try {
    const list = members(await loadFeed()).sort((a, b) => b.last.localeCompare(a.last));
    document.getElementById("members-summary").textContent = list.length
      ? `${plural(list.length, "person has", "people have")} posted here.` : "Nobody has posted yet.";
    container.replaceChildren(h("ul", { className: "member-list" },
      h("li", { className: "member-head", "aria-hidden": "true" }, h("span", {}, "Member"), h("span", {}, "Posts"), h("span", {}, "Last post")),
      list.map((m) => h("li", {},
        h("a", { className: "member-name", href: userUrl(m.login) }, avatar(m, 24), h("span", {}, m.login),
          m.login.toLowerCase() === ADMIN_LOGIN.toLowerCase() && h("span", { className: "badge" }, "Owner")),
        h("span", { className: "stat" }, String(m.posts), h("span", { className: "unit" }, m.posts === 1 ? " post" : " posts")),
        h("span", { className: "stat last" }, time(m.last))))));
  } catch (error) {
    status(container, error.message, renderMembers);
  }
}

async function renderProfile(container) {
  const login = new URLSearchParams(location.search).get("u") || "";
  try {
    const feed = await loadFeed();
    const person = members(feed).find((m) => m.login.toLowerCase() === login.toLowerCase());
    const head = document.getElementById("profile-head");
    if (!person) {
      document.title = `Member not found · ${SITE_NAME}`;
      head.replaceChildren(h("h1", {}, "Member not found"));
      return status(container, `${login || "That person"} hasn't posted here.`);
    }
    document.title = `${person.login} · ${SITE_NAME}`;
    head.replaceChildren(
      avatar(person, 56),
      h("div", {},
        h("h1", {}, person.login, person.login.toLowerCase() === ADMIN_LOGIN.toLowerCase() && h("span", { className: "badge" }, "Owner")),
        h("p", { className: "meta" },
          `${plural(person.topics, "topic", "topics")} · ${plural(person.posts - person.topics, "reply", "replies")} · first posted `,
          time(person.first), " · ",
          h("a", { href: `https://github.com/${encodeURIComponent(person.login)}`, target: "_blank", rel: "noopener" }, "GitHub profile"))));
    const posts = feed.posts.filter((p) => p.author?.login.toLowerCase() === person.login.toLowerCase());
    container.replaceChildren(h("p", { className: "label" }, "Posts"), postList(posts, feed, { showAuthor: false }));
  } catch (error) {
    status(container, error.message, renderProfile);
  }
}

// Start whichever page this is.
const pages = {
  latest: (el) => renderTopicIndex(el, null, { limit: 30 }),
  "popular-tags": renderPopularTags,
  changelog: renderChangelog,
  recent: renderRecent,
  "topic-index": (el) => renderTopicIndex(el, document.body.dataset.board),
  topic: renderTopic,
  "search-results": renderSearch,
  members: renderMembers,
  profile: renderProfile,
};
document.addEventListener("DOMContentLoaded", () => {
  for (const [id, render] of Object.entries(pages)) {
    const el = document.getElementById(id);
    if (el && (id !== "topic-index" || document.body.dataset.board)) render(el);
  }

  // Board page: when someone posts in the comment box, refresh the topic list.
  const index = document.getElementById("topic-index");
  if (!index || !document.body.dataset.board) return;
  let lastCount = null;
  window.addEventListener("message", (event) => {
    if (event.origin !== "https://giscus.app") return;
    const d = event.data?.giscus?.discussion;
    if (!d) return;
    const count = (d.totalCommentCount ?? 0) + (d.totalReplyCount ?? 0);
    if (lastCount !== null && count !== lastCount) {
      loadFeed({ fresh: true });
      renderTopicIndex(index, document.body.dataset.board);
    }
    lastCount = count;
  });
});
