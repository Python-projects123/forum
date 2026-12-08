// "Your comments" panel: lets a signed-in visitor edit or delete their own comments
// on the current board. Sign-in goes through the forum's GitHub App via the small
// helper on Cloudflare Pages (see auth/). The token stays in this browser only.

const TOKEN_KEY = "forum_token";
const [OWNER, REPO] = GISCUS.repo.split("/");

const manage = {
  token: null,
  discussionNumber: null,
  viewer: null,
  comments: [],
  editingId: null,
  draft: null,
  confirmingId: null,
  banningLogin: null, // owner only: the author whose ban is waiting for confirmation
  bans: new Set(),    // owner only: banned logins, lowercased
  notice: "",
};

const els = {
  toggle: document.getElementById("mine-toggle"),
  panel: document.getElementById("mine"),
  upload: document.getElementById("upload-image"),
  file: document.getElementById("upload-file"),
};

// Image uploads go through the sign-in helper, which saves them into the forum repo.
const UPLOAD_MAX = 25 * 1024 * 1024;

async function uploadImage(file) {
  if (file.size > UPLOAD_MAX) throw new Error("Images can be up to 25 MB.");
  const response = await fetch(`${AUTH_URL}/upload`, {
    method: "POST",
    headers: { Authorization: `bearer ${manage.token}`, "Content-Type": file.type || "application/octet-stream" },
    body: file,
  });
  const data = await response.json().catch(() => ({}));
  if (response.status === 401) {
    signOut(data.error || "Your sign-in expired. Sign in again to upload images.");
    throw new Error("signed-out");
  }
  if (!response.ok) throw new Error(data.error || `the upload failed (${response.status})`);
  const alt = file.name.replace(/\.[^.]+$/, "").replace(/[[\]]/g, "") || "image";
  return `![${alt}](${data.url})`;
}

// Opens the file picker; resolves with the chosen file, or null if cancelled.
function pickImage() {
  return new Promise((resolve) => {
    els.file.value = "";
    els.file.onchange = () => resolve(els.file.files[0] || null);
    els.file.oncancel = () => resolve(null);
    els.file.click();
  });
}

async function uploadFromBoard() {
  if (!manage.token) return signIn();
  const file = await pickImage();
  if (!file) return;
  els.panel.hidden = false;
  els.upload.disabled = true;
  manage.notice = `Uploading ${file.name}…`;
  render();
  try {
    const markdown = await uploadImage(file);
    const copied = await navigator.clipboard?.writeText(markdown).then(() => true, () => false);
    manage.notice = `Image uploaded. ${copied ? "Its link is copied, so paste" : "Paste"} this into your comment: ${markdown}`;
  } catch (error) {
    if (error.message === "signed-out") return;
    manage.notice = `That didn't work: ${error.message}`;
  } finally {
    els.upload.disabled = false;
  }
  render();
}

// Sign-in

function takeTokenFromUrl() {
  const match = location.hash.match(/forum_token=([^&]+)/);
  if (!match) return;
  localStorage.setItem(TOKEN_KEY, match[1]);
  history.replaceState(null, "", location.pathname + location.search);
  return true;
}

function signIn() {
  const back = location.href.split("#")[0];
  location.href = `${AUTH_URL}/login?return=${encodeURIComponent(back)}`;
}

function signOut(notice = "") {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem("forum_user");
  forumAuth.render();
  Object.assign(manage, { token: null, viewer: null, comments: [], editingId: null, draft: null, confirmingId: null, notice });
  els.panel.hidden = !notice;
  render();
}

// GitHub API

async function gql(query, variables) {
  const response = await fetch("https://api.github.com/graphql", {
    method: "POST",
    headers: { Authorization: `bearer ${manage.token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ query, variables }),
  });
  if (response.status === 401) {
    signOut("Your sign-in expired. Sign in again to edit your comments.");
    throw new Error("signed-out");
  }
  const result = await response.json();
  if (result.errors) throw new Error(result.errors[0].message);
  return result.data;
}

const FIELDS = "id body createdAt author { login } viewerCanUpdate viewerCanDelete";

async function loadComments() {
  if (!manage.token) return;
  if (!manage.discussionNumber) {
    manage.comments = [];
    render();
    return;
  }
  const data = await gql(
    `query($owner: String!, $name: String!, $number: Int!) {
      viewer { login }
      repository(owner: $owner, name: $name) {
        discussion(number: $number) {
          comments(first: 100) { nodes { ${FIELDS} replies(first: 100) { nodes { ${FIELDS} } } } }
        }
      }
    }`,
    { owner: OWNER, name: REPO, number: manage.discussionNumber },
  );
  manage.viewer = data.viewer.login;
  const all = [];
  for (const comment of data.repository.discussion?.comments.nodes || []) {
    all.push({ ...comment, isReply: false });
    for (const reply of comment.replies.nodes) all.push({ ...reply, isReply: true });
  }
  manage.comments = all
    .filter((c) => isModerator() || c.author?.login === manage.viewer)
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  if (isModerator()) await loadBans().catch(() => {});
  render();
}

// Owner tools: banning goes through the sign-in helper, which checks it's really you.
async function helperRequest(path, options = {}) {
  const response = await fetch(`${AUTH_URL}${path}`, {
    ...options,
    headers: { Authorization: `bearer ${manage.token}`, "Content-Type": "application/json" },
  });
  const data = await response.json().catch(() => ({}));
  if (response.status === 401) {
    signOut(data.error || "Your sign-in expired. Sign in again to edit your comments.");
    throw new Error("signed-out");
  }
  if (!response.ok) throw new Error(data.error || `request failed (${response.status})`);
  return data;
}

async function loadBans() {
  const { bans } = await helperRequest("/admin/accounts");
  manage.bans = new Set(bans.filter((b) => b.type === "login").map((b) => b.value));
}

async function banUser(login) {
  const { removed } = await helperRequest("/admin/ban", { method: "POST", body: JSON.stringify({ type: "login", value: login }) });
  manage.bans.add(login.toLowerCase());
  manage.banningLogin = null;
  manage.notice = `Banned ${login}. ${removed === null || removed === undefined
    ? "Their comments will be removed shortly."
    : `Removed ${removed} ${removed === 1 ? "comment" : "comments"} by them across all boards.`} New ones are removed when a board is opened.`;
  await afterChange();
}

async function unbanUser(login) {
  await helperRequest("/admin/ban", { method: "DELETE", body: JSON.stringify({ type: "login", value: login }) });
  manage.bans.delete(login.toLowerCase());
  manage.notice = `Lifted the ban on ${login}. Comments already removed don't come back.`;
  render();
}

async function saveEdit(id, body) {
  await gql(
    `mutation($id: ID!, $body: String!) { updateDiscussionComment(input: { commentId: $id, body: $body }) { comment { id } } }`,
    { id, body },
  );
  stopEditing();
  manage.notice = "Comment saved.";
  await afterChange();
}

// Deleting goes through the sign-in helper, which checks you wrote the comment (or are
// the forum owner) and deletes it as the forum's GitHub App.
async function deleteComment(id) {
  const response = await fetch(`${AUTH_URL}/comments/delete`, {
    method: "POST",
    headers: { Authorization: `bearer ${manage.token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ id }),
  });
  const data = await response.json().catch(() => ({}));
  if (response.status === 401) {
    signOut(data.error || "Your sign-in expired. Sign in again to edit your comments.");
    throw new Error("signed-out");
  }
  if (!response.ok) throw new Error(data.error || `couldn't delete (${response.status})`);
  manage.confirmingId = null;
  manage.notice = "Comment deleted.";
  await afterChange();
}

async function afterChange() {
  const frame = document.querySelector("iframe.giscus-frame");
  if (frame) frame.src = frame.src;
  await loadComments();
}

// Rendering

const dateFormat = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" });

function button(text, onClick, className = "") {
  const el = document.createElement("button");
  el.type = "button";
  el.textContent = text;
  if (className) el.className = className;
  el.addEventListener("click", onClick);
  return el;
}

function render() {
  const signedIn = Boolean(manage.token);
  els.toggle.hidden = !signedIn; // signing in is the Login button in the top bar
  els.toggle.textContent = !signedIn ? "Sign in to edit your comments"
    : isModerator() ? (els.panel.hidden ? "Moderate" : "Hide moderation")
    : els.panel.hidden ? "Edit your comments" : "Hide your comments";
  els.panel.replaceChildren();
  if (els.panel.hidden) return;

  const head = document.createElement("div");
  head.className = "mine-head";
  const title = document.createElement("p");
  title.className = "mine-title";
  title.textContent = !signedIn || !manage.viewer ? "Your comments"
    : isModerator() ? `All comments on this board, signed in as ${manage.viewer} (moderator)`
    : `Your comments, signed in as ${manage.viewer}`;
  head.append(title);
  if (signedIn) head.append(button("Sign out", () => signOut(), "quiet"));
  els.panel.append(head);

  if (manage.notice) {
    const notice = document.createElement("p");
    notice.className = "mine-notice";
    notice.setAttribute("role", "status");
    notice.textContent = manage.notice;
    els.panel.append(notice);
  }
  if (!signedIn) return;

  if (!manage.comments.length) {
    const empty = document.createElement("p");
    empty.className = "meta";
    empty.textContent = isModerator() ? "No comments on this board yet." : "You haven't commented on this board yet.";
    els.panel.append(empty);
    return;
  }

  const list = document.createElement("ul");
  list.className = "mine-list";
  for (const comment of manage.comments) list.append(renderComment(comment));
  els.panel.append(list);
}

function renderComment(comment) {
  const item = document.createElement("li");
  const meta = document.createElement("p");
  meta.className = "meta mine-meta";
  const by = isModerator() ? `${comment.author?.login || "deleted account"}, ` : "";
  meta.textContent = `${by}${comment.isReply ? "Reply" : "Topic"}, ${dateFormat.format(new Date(comment.createdAt))}`;
  item.append(meta);

  if (manage.editingId === comment.id) {
    // The draft lives in state so a refresh while typing doesn't wipe it.
    if (manage.draft === null) manage.draft = comment.body;
    const area = document.createElement("textarea");
    area.value = manage.draft;
    area.rows = Math.min(12, Math.max(3, manage.draft.split("\n").length + 1));
    area.setAttribute("aria-label", "Edit comment. Ctrl+Enter saves, Escape cancels.");
    area.addEventListener("input", () => { manage.draft = area.value; });

    const actions = document.createElement("div");
    actions.className = "mine-actions";
    const submit = async () => {
      if (!area.value.trim()) return area.focus();
      save.disabled = true;
      await saveEdit(comment.id, area.value).catch(showError);
    };
    const cancel = () => { stopEditing(); render(); };
    const save = button("Save", submit, "primary");
    area.addEventListener("keydown", (event) => {
      if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) { event.preventDefault(); submit(); }
      if (event.key === "Escape") { event.preventDefault(); cancel(); }
    });
    const addImage = button("Add image", async () => {
      const at = area.selectionStart ?? manage.draft.length;
      const file = await pickImage();
      if (!file) return;
      addImage.disabled = true;
      addImage.textContent = "Uploading…";
      try {
        const markdown = await uploadImage(file);
        const text = manage.draft;
        const before = text.slice(0, at);
        const spacer = before && !before.endsWith("\n") ? "\n" : "";
        manage.draft = `${before}${spacer}${markdown}\n${text.slice(at)}`;
        manage.notice = "";
        render();
      } catch (error) {
        showError(error);
      }
    }, "quiet");
    actions.append(save, addImage, button("Cancel", cancel, "quiet"));
    item.append(area, actions);
    queueMicrotask(() => {
      area.focus();
      area.setSelectionRange(area.value.length, area.value.length);
    });
    return item;
  }

  const body = document.createElement("p");
  body.className = "mine-body";
  body.append(...linkify(comment.body));
  item.append(body);

  const actions = document.createElement("div");
  actions.className = "mine-actions";
  if (manage.confirmingId === comment.id) {
    const ask = document.createElement("span");
    ask.textContent = "Delete this comment? This can't be undone.";
    const confirm = button("Delete", async () => {
      confirm.disabled = true;
      await deleteComment(comment.id).catch(showError);
    }, "danger");
    actions.append(ask, confirm, button("Keep", () => { manage.confirmingId = null; render(); }, "quiet"));
  } else if (manage.banningLogin && manage.banningLogin === comment.author?.login) {
    const login = comment.author.login;
    const ask = document.createElement("span");
    ask.textContent = `Ban ${login}? All their comments on every board will be deleted.`;
    const confirm = button("Ban", async () => {
      confirm.disabled = true;
      await banUser(login).catch(showError);
    }, "danger");
    actions.append(ask, confirm, button("Keep", () => { manage.banningLogin = null; render(); }, "quiet"));
  } else {
    // Moderators can delete anyone's comment but only edit their own.
    if (comment.viewerCanUpdate && comment.author?.login === manage.viewer) {
      actions.append(button("Edit", () => { Object.assign(manage, { editingId: comment.id, draft: null, confirmingId: null, notice: "" }); render(); }, "quiet"));
    }
    if (isModerator() || comment.author?.login === manage.viewer) {
      actions.append(button("Delete", () => { stopEditing(); Object.assign(manage, { confirmingId: comment.id, banningLogin: null, notice: "" }); render(); }, "quiet"));
    }
    // The owner can ban anyone else who has commented.
    const author = comment.author?.login;
    if (isModerator() && author && author !== manage.viewer) {
      actions.append(manage.bans.has(author.toLowerCase())
        ? button("Unban", () => unbanUser(author).catch(showError), "quiet")
        : button("Ban", () => { stopEditing(); Object.assign(manage, { banningLogin: author, confirmingId: null, notice: "" }); render(); }, "quiet"));
    }
  }
  item.append(actions);
  return item;
}

// Links in comment text. A typed web address starts as plain text and becomes a
// link once its site answers. Browsers hide other sites' responses, so this can
// tell that a site exists, not whether that exact page does.
const URL_PATTERN = /https?:\/\/[^\s<>()[\]"']+[^\s<>()[\]"'.,!?;:]/g;
const reachable = new Map(); // url -> Promise<boolean>

function checkReachable(url) {
  if (!reachable.has(url)) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    reachable.set(url, fetch(url, { method: "HEAD", mode: "no-cors", signal: controller.signal, referrerPolicy: "no-referrer" })
      .then(() => true, () => false)
      .finally(() => clearTimeout(timer)));
  }
  return reachable.get(url);
}

function linkify(text) {
  const parts = [];
  let last = 0;
  for (const match of text.matchAll(URL_PATTERN)) {
    if (match.index > last) parts.push(document.createTextNode(text.slice(last, match.index)));
    const url = match[0];
    const span = document.createElement("span");
    span.textContent = url;
    checkReachable(url).then((ok) => {
      if (!ok || !span.isConnected) return;
      const link = document.createElement("a");
      link.className = "text-link";
      link.href = url;
      link.target = "_blank";
      link.rel = "noopener noreferrer nofollow";
      link.textContent = url;
      span.replaceWith(link);
    });
    parts.push(span);
    last = match.index + url.length;
  }
  if (last < text.length) parts.push(document.createTextNode(text.slice(last)));
  return parts;
}

function showError(error) {
  if (error.message === "signed-out") return;
  manage.notice = `That didn't work: ${error.message}`;
  render();
}

// Wiring

function startManage() {
  takeTokenFromUrl();
  manage.token = localStorage.getItem(TOKEN_KEY);
  els.panel.hidden = !manage.token;

  els.upload.addEventListener("click", uploadFromBoard);

  els.toggle.addEventListener("click", () => {
    if (!manage.token) return signIn();
    els.panel.hidden = !els.panel.hidden;
    manage.notice = "";
    render();
  });

  // giscus reports the board's discussion once it exists, and again as it changes.
  // Reload the panel when the board is first found or someone posts.
  let lastCount = null;
  window.addEventListener("message", (event) => {
    if (event.origin !== "https://giscus.app") return;
    const discussion = event.data?.giscus?.discussion;
    const number = Number(discussion?.url?.split("/").pop());
    if (!number) return;
    const count = (discussion.totalCommentCount ?? 0) + (discussion.totalReplyCount ?? 0);
    if (number === manage.discussionNumber && count === lastCount) return;
    manage.discussionNumber = number;
    lastCount = count;
    loadComments().catch(showError);
  });

  // Don't lose an unsaved edit by navigating away.
  window.addEventListener("beforeunload", (event) => {
    if (manage.editingId && manage.draft !== null && manage.draft !== currentBody(manage.editingId)) {
      event.preventDefault();
    }
  });

  render();
  if (manage.token) loadComments().catch(showError);
}

function isModerator() {
  return Boolean(manage.viewer) && manage.viewer.toLowerCase() === ADMIN_LOGIN.toLowerCase();
}

function stopEditing() {
  manage.editingId = null;
  manage.draft = null;
}

function currentBody(id) {
  return manage.comments.find((c) => c.id === id)?.body;
}

// Only on a real board page (app.js marks it); a bad board link has no panel.
if (els.toggle && document.body.dataset.board) startManage();
