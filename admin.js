// Admin page: accounts (with the IPs the sign-in helper has seen), bans, and banning.
// Only works for the forum owner: the helper checks this on every request.

const TOKEN_KEY = "forum_token";
const [OWNER, REPO] = GISCUS.repo.split("/");

const state = { token: null, viewer: null, accounts: [], bans: [] };
const els = {
  status: document.getElementById("status"),
  notice: document.getElementById("notice"),
  admin: document.getElementById("admin"),
  form: document.getElementById("ban-form"),
  type: document.getElementById("ban-type"),
  value: document.getElementById("ban-value"),
  reason: document.getElementById("ban-reason"),
  bans: document.getElementById("bans"),
  accounts: document.getElementById("accounts"),
};

const dateFormat = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" });
const when = (iso) => (iso ? dateFormat.format(new Date(iso)) : "never");

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key === "onClick") node.addEventListener("click", value);
    else node[key] = value;
  }
  node.append(...children.filter((c) => c !== null && c !== undefined && c !== false));
  return node;
}

const button = (text, onClick, className = "quiet") => el("button", { type: "button", className, onClick }, text);

function notify(message) {
  els.notice.textContent = message;
  els.notice.hidden = !message;
}

// Sign-in (same sign-in as "Sign in to edit your comments")

function takeTokenFromUrl() {
  const match = location.hash.match(/forum_token=([^&]+)/);
  if (!match) return;
  localStorage.setItem(TOKEN_KEY, match[1]);
  history.replaceState(null, "", location.pathname + location.search);
}

function signIn() {
  location.href = `${AUTH_URL}/login?return=${encodeURIComponent(location.href.split("#")[0])}`;
}

function showSignIn(message) {
  els.status.replaceChildren(message + " ", button("Sign in", signIn, "manage"));
  els.admin.hidden = true;
}

// API calls

async function helper(path, options = {}) {
  const response = await fetch(`${AUTH_URL}${path}`, {
    ...options,
    headers: { Authorization: `bearer ${state.token}`, "Content-Type": "application/json", ...options.headers },
  });
  const data = await response.json().catch(() => ({}));
  if (response.status === 401) {
    localStorage.removeItem(TOKEN_KEY);
    showSignIn("Your sign-in expired.");
    throw new Error("signed-out");
  }
  if (!response.ok) throw new Error(data.error || `request failed (${response.status})`);
  return data;
}

async function gql(query, variables = {}) {
  const response = await fetch("https://api.github.com/graphql", {
    method: "POST",
    headers: { Authorization: `bearer ${state.token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ query, variables }),
  });
  if (response.status === 401) {
    localStorage.removeItem(TOKEN_KEY);
    showSignIn("Your sign-in expired.");
    throw new Error("signed-out");
  }
  const result = await response.json();
  if (result.errors) throw new Error(result.errors[0].message);
  return result.data;
}

// Blocking on GitHub stops a banned account commenting in your repos, including through giscus.
async function githubBlock(login, block) {
  const response = await fetch(`https://api.github.com/user/blocks/${encodeURIComponent(login)}`, {
    method: block ? "PUT" : "DELETE",
    headers: { Authorization: `bearer ${state.token}`, Accept: "application/vnd.github+json" },
  });
  // 422 on block means already blocked; 404 on unblock means it wasn't blocked.
  return response.ok || (block && response.status === 422) || (!block && response.status === 404);
}

// Everyone who has posted on any board, from the board discussions.
async function loadPosters() {
  const data = await gql(
    `query($owner: String!, $name: String!, $category: ID!) {
      repository(owner: $owner, name: $name) {
        discussions(first: 50, categoryId: $category) {
          nodes {
            title
            comments(first: 100) {
              nodes {
                author { login avatarUrl }
                createdAt
                replies(first: 100) { nodes { author { login avatarUrl } createdAt } }
              }
            }
          }
        }
      }
    }`,
    { owner: OWNER, name: REPO, category: GISCUS.categoryId },
  );
  const posters = new Map();
  for (const discussion of data.repository.discussions.nodes) {
    const slug = discussion.title.replace(/^board:/, "");
    const boardName = BOARDS.find((b) => b.slug === slug)?.name || slug;
    const posts = discussion.comments.nodes.flatMap((c) => [c, ...c.replies.nodes]);
    for (const post of posts) {
      if (!post.author) continue;
      const key = post.author.login.toLowerCase();
      const entry = posters.get(key) || { login: post.author.login, avatar: post.author.avatarUrl, posts: 0, lastPost: null, boards: new Set() };
      entry.posts += 1;
      entry.boards.add(boardName);
      if (!entry.lastPost || post.createdAt > entry.lastPost) entry.lastPost = post.createdAt;
      posters.set(key, entry);
    }
  }
  return posters;
}

async function load() {
  const [{ accounts, bans }, posters] = await Promise.all([helper("/admin/accounts"), loadPosters()]);
  const merged = new Map(posters);
  for (const account of accounts) {
    const key = account.login.toLowerCase();
    merged.set(key, { ...(merged.get(key) || { login: account.login, posts: 0, boards: new Set() }), seen: account });
  }
  state.accounts = [...merged.values()].sort((a, b) =>
    (b.lastPost || b.seen?.lastSeen || "").localeCompare(a.lastPost || a.seen?.lastSeen || ""));
  state.bans = bans;
  render();
}

// Banning

const isBanned = (type, value) => state.bans.some((b) => b.type === type && b.value === value.toLowerCase());

async function ban(type, value, reason = "") {
  notify("");
  try {
    await helper("/admin/ban", { method: "POST", body: JSON.stringify({ type, value, reason }) });
    state.bans = state.bans.filter((b) => !(b.type === type && b.value === value.toLowerCase()));
    state.bans.unshift({ type, value: type === "login" ? value.toLowerCase() : value, reason, at: new Date().toISOString() });
    let message = `Banned ${value} from signing in and uploading.`;
    if (type === "login") {
      message += (await githubBlock(value, true))
        ? " Also blocked on GitHub, so they can't comment in your repos."
        : " Couldn't block them on GitHub: give the forum's GitHub App the \"Block another user\" permission, then sign in again.";
    }
    notify(message);
    render();
  } catch (error) {
    if (error.message !== "signed-out") notify(`That didn't work: ${error.message}`);
  }
}

async function unban(type, value) {
  notify("");
  try {
    await helper("/admin/ban", { method: "DELETE", body: JSON.stringify({ type, value }) });
    state.bans = state.bans.filter((b) => !(b.type === type && b.value === value.toLowerCase()));
    let message = `Lifted the ban on ${value}.`;
    if (type === "login" && !(await githubBlock(value, false))) message += " They may still be blocked on GitHub: check github.com/settings/blocked_users.";
    notify(message);
    render();
  } catch (error) {
    if (error.message !== "signed-out") notify(`That didn't work: ${error.message}`);
  }
}

// Rendering

function render() {
  els.bans.replaceChildren(...(state.bans.length
    ? state.bans.map((b) => el("li", {},
        el("div", { className: "admin-row" },
          el("span", {}, `${b.type === "ip" ? "IP" : "Account"} ${b.value}`),
          el("span", { className: "meta" }, `${b.reason ? `${b.reason}, ` : ""}${when(b.at)}`)),
        el("div", { className: "mine-actions" }, button("Unban", () => unban(b.type, b.value)))))
    : [el("li", { className: "meta" }, "No bans.")]));

  els.accounts.replaceChildren(...(state.accounts.length
    ? state.accounts.map(renderAccount)
    : [el("li", { className: "meta" }, "No accounts yet. They appear when someone posts or signs in.")]));
}

function renderAccount(account) {
  const bannedAccount = isBanned("login", account.login);
  const ips = account.seen?.ips || [];
  const summary = [
    account.posts ? `${account.posts} ${account.posts === 1 ? "post" : "posts"} in ${[...account.boards].join(", ")}` : "No posts",
    account.lastPost && `Last posted ${when(account.lastPost)}`,
    account.seen && `Last signed in ${when(account.seen.lastSeen)}`,
  ].filter(Boolean).join(". ");

  const ipList = ips.length
    ? el("ul", { className: "ip-list" }, ...ips.map((entry) => {
        const banned = isBanned("ip", entry.ip);
        return el("li", {},
          el("span", {}, entry.ip),
          el("span", { className: "meta" }, `${entry.country ? `${entry.country}, ` : ""}seen ${entry.count || 1}× until ${when(entry.lastSeen)}${banned ? ", banned" : ""}`),
          banned ? button("Unban IP", () => unban("ip", entry.ip)) : button("Ban IP", () => ban("ip", entry.ip)));
      }))
    : el("p", { className: "meta admin-note" }, "IP unknown: this account has only posted through the comment box, which doesn't pass through your sign-in helper.");

  return el("li", {},
    el("div", { className: "admin-row" },
      el("a", { href: `https://github.com/${account.login}`, target: "_blank", rel: "noopener", className: "admin-login" }, account.login),
      el("span", { className: "meta" }, bannedAccount ? "Banned" : "")),
    el("p", { className: "meta admin-note" }, summary),
    ipList,
    el("div", { className: "mine-actions" },
      account.login.toLowerCase() === ADMIN_LOGIN.toLowerCase() ? el("span", {}, "You")
        : bannedAccount ? button("Unban account", () => unban("login", account.login))
        : button("Ban account", () => ban("login", account.login))));
}

// Start

async function start() {
  takeTokenFromUrl();
  state.token = localStorage.getItem(TOKEN_KEY);
  if (!state.token) return showSignIn("Sign in as the forum owner to use this page.");
  try {
    state.viewer = (await gql("query { viewer { login } }")).viewer.login;
    if (state.viewer.toLowerCase() !== ADMIN_LOGIN.toLowerCase()) {
      els.status.textContent = `Only the forum owner can use this page. You're signed in as ${state.viewer}.`;
      return;
    }
    els.status.textContent = `Signed in as ${state.viewer}. Accounts list everyone who has posted or signed in.`;
    els.admin.hidden = false;
    await load();
  } catch (error) {
    if (error.message !== "signed-out") notify(`Couldn't load: ${error.message}`);
  }
}

els.form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const value = els.value.value.trim();
  if (!value) return;
  await ban(els.type.value, value, els.reason.value.trim());
  els.value.value = "";
  els.reason.value = "";
});

start();
