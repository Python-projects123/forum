// Threads are GitHub Issues; a thread's label is its board.
// Reading uses GitHub's public API (no sign-in, 60 requests an hour per visitor).
// Replying uses utterances, which posts comments on the issue.

const API = `https://api.github.com/repos/${FORUM.repo}`;
const CACHE_MS = 60_000;
const app = document.getElementById("app");
const crumbs = document.getElementById("crumbs");

async function api(path, accept = "application/vnd.github+json") {
  const key = `gh:${accept}:${path}`;
  const cached = JSON.parse(sessionStorage.getItem(key) || "null");
  if (cached && Date.now() - cached.time < CACHE_MS) return cached.data;

  const response = await fetch(API + path, { headers: { Accept: accept } });
  if (response.status === 403 || response.status === 429) throw new Error("rate-limit");
  if (response.status === 404) throw new Error("not-found");
  if (!response.ok) throw new Error("network");

  const data = await response.json();
  try { sessionStorage.setItem(key, JSON.stringify({ time: Date.now(), data })); } catch {}
  return data;
}

async function openThreads(label) {
  const query = label ? `&labels=${encodeURIComponent(label)}` : "";
  const issues = await api(`/issues?state=open&sort=updated&per_page=100${query}`);
  return issues.filter((issue) => !issue.pull_request);
}

function esc(text) {
  const div = document.createElement("div");
  div.textContent = text;
  return div.innerHTML;
}

const relative = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
function timeAgo(iso) {
  const seconds = (new Date(iso) - Date.now()) / 1000;
  const units = [["year", 31536000], ["month", 2592000], ["week", 604800], ["day", 86400], ["hour", 3600], ["minute", 60]];
  for (const [unit, size] of units) {
    if (Math.abs(seconds) >= size) return relative.format(Math.round(seconds / size), unit);
  }
  return "just now";
}

function boardOf(issue) {
  return BOARDS.find((board) => issue.labels.some((label) => label.name === board.slug));
}

function newThreadUrl(board) {
  return `https://github.com/${FORUM.repo}/issues/new?template=${board.slug}.md`;
}

function setCrumbs(items) {
  crumbs.innerHTML = items
    .map(([text, href]) => (href ? `<a href="${href}">${esc(text)}</a>` : `<span aria-current="page">${esc(text)}</span>`))
    .join('<span class="sep" aria-hidden="true">/</span>');
}

function showError(error) {
  const messages = {
    "rate-limit": "GitHub allows 60 page loads an hour from your network, and that limit has been reached. Wait a few minutes, then reload.",
    "not-found": "This page doesn't exist. It may have been deleted or the link may be wrong.",
    network: "The forum couldn't reach GitHub. Check your connection, then reload.",
  };
  app.innerHTML = `<p class="notice">${messages[error.message] || messages.network}</p>`;
}

// Home: board table
async function renderHome() {
  document.title = FORUM.name;
  setCrumbs([]);
  const threads = await openThreads();

  const rows = BOARDS.map((board) => {
    const inBoard = threads.filter((t) => boardOf(t) === board);
    const replies = inBoard.reduce((sum, t) => sum + t.comments, 0);
    const latest = inBoard[0];
    const latestCell = latest
      ? `<a href="?t=${latest.number}">${esc(latest.title)}</a>
         <span class="muted">${esc(latest.user.login)}, ${timeAgo(latest.updated_at)}</span>`
      : `<span class="muted">No threads yet</span>`;
    return `
      <tr>
        <td>
          <div class="board-cell">
          <span class="swatch" style="--board:${board.color}"></span>
          <div>
            <a class="board-name" href="?b=${board.slug}">${esc(board.name)}</a>
            <p class="muted">${esc(board.description)}</p>
          </div>
          </div>
        </td>
        <td class="num" data-label="Threads">${inBoard.length}</td>
        <td class="num" data-label="Replies">${replies}</td>
        <td class="latest" data-label="Latest">${latestCell}</td>
      </tr>`;
  }).join("");

  app.innerHTML = `
    <h1 class="page-title">Boards</h1>
    <table class="table boards">
      <thead><tr><th>Board</th><th class="num">Threads</th><th class="num">Replies</th><th>Latest</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>
    <p class="footnote">Sign in with GitHub to post. Threads are stored as <a href="https://github.com/${FORUM.repo}/issues">issues in the forum's repository</a>.</p>`;
}

// Board: thread list
async function renderBoard(slug) {
  const board = BOARDS.find((b) => b.slug === slug);
  if (!board) throw new Error("not-found");
  document.title = `${board.name} · ${FORUM.name}`;
  setCrumbs([[FORUM.name, "./"], [board.name]]);
  const threads = await openThreads(board.slug);

  const rows = threads.map((t) => `
    <tr>
      <td>
        <div class="thread-cell">
        <img class="avatar" src="${t.user.avatar_url}&s=64" alt="" width="32" height="32" loading="lazy">
        <div>
          <a class="thread-title" href="?t=${t.number}">${esc(t.title)}</a>
          <p class="muted">Started by ${esc(t.user.login)}, ${timeAgo(t.created_at)}</p>
        </div>
        </div>
      </td>
      <td class="num" data-label="Replies">${t.comments}</td>
      <td class="activity" data-label="Last activity">${timeAgo(t.updated_at)}</td>
    </tr>`).join("");

  app.innerHTML = `
    <div class="board-head" style="--board:${board.color}">
      <div>
        <h1 class="page-title">${esc(board.name)}</h1>
        <p class="muted">${esc(board.description)}</p>
      </div>
      <a class="button" href="${newThreadUrl(board)}" target="_blank" rel="noopener">New thread</a>
    </div>
    ${threads.length
      ? `<table class="table threads">
           <thead><tr><th>Thread</th><th class="num">Replies</th><th>Last activity</th></tr></thead>
           <tbody>${rows}</tbody>
         </table>`
      : `<div class="empty">
           <p>No threads in ${esc(board.name)} yet.</p>
           <a class="button" href="${newThreadUrl(board)}" target="_blank" rel="noopener">Start the first one</a>
         </div>`}
    <p class="footnote">New thread opens GitHub in a new tab. Your thread shows up here within a minute of posting.</p>`;
}

// Thread: opening post + replies
async function renderThread(number) {
  const issue = await api(`/issues/${number}`, "application/vnd.github.html+json");
  if (issue.pull_request) throw new Error("not-found");
  const board = boardOf(issue);
  document.title = `${issue.title} · ${FORUM.name}`;
  setCrumbs([[FORUM.name, "./"], ...(board ? [[board.name, `?b=${board.slug}`]] : []), [issue.title]]);

  const replyWord = issue.comments === 1 ? "reply" : "replies";
  app.innerHTML = `
    <h1 class="thread-heading">${esc(issue.title)}</h1>
    <p class="muted thread-meta">${issue.comments} ${replyWord}${issue.state === "closed" ? ". This thread is closed." : ""}</p>
    <article class="post" style="--board:${board ? board.color : "#5d6b7e"}">
      <aside class="author">
        <img class="avatar large" src="${issue.user.avatar_url}&s=128" alt="" width="64" height="64">
        <a href="${issue.user.html_url}" target="_blank" rel="noopener">${esc(issue.user.login)}</a>
        <span class="role">Original poster</span>
      </aside>
      <div class="post-body">
        <p class="muted post-date">Posted ${timeAgo(issue.created_at)}</p>
        <div class="markdown">${issue.body_html || '<p class="muted">No message.</p>'}</div>
      </div>
    </article>
    <h2 class="replies-heading">Replies</h2>
    <div id="replies"></div>
    <p class="footnote">Replies are posted with your GitHub account. You can also <a href="${issue.html_url}" target="_blank" rel="noopener">reply on GitHub</a>.</p>`;

  const script = document.createElement("script");
  script.src = "https://utteranc.es/client.js";
  script.async = true;
  script.crossOrigin = "anonymous";
  script.setAttribute("repo", FORUM.repo);
  script.setAttribute("issue-number", String(issue.number));
  script.setAttribute("theme", "github-light");
  document.getElementById("replies").append(script);
}

const params = new URLSearchParams(location.search);
const route = params.has("t") ? renderThread(Number(params.get("t")))
  : params.has("b") ? renderBoard(params.get("b"))
  : renderHome();
route.catch(showError);
