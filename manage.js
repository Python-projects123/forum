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
  notice: "",
};

const els = {
  toggle: document.getElementById("mine-toggle"),
  panel: document.getElementById("mine"),
};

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
    .filter((c) => c.author?.login === manage.viewer)
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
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

async function deleteComment(id) {
  await gql(`mutation($id: ID!) { deleteDiscussionComment(input: { id: $id }) { comment { id } } }`, { id });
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
  els.toggle.textContent = signedIn ? (els.panel.hidden ? "Edit your comments" : "Hide your comments") : "Sign in to edit your comments";
  els.panel.replaceChildren();
  if (els.panel.hidden) return;

  const head = document.createElement("div");
  head.className = "mine-head";
  const title = document.createElement("p");
  title.className = "mine-title";
  title.textContent = signedIn && manage.viewer ? `Your comments, signed in as ${manage.viewer}` : "Your comments";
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
    empty.textContent = "You haven't commented on this board yet.";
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
  meta.textContent = `${comment.isReply ? "Reply" : "Topic"}, ${dateFormat.format(new Date(comment.createdAt))}`;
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
    actions.append(save, button("Cancel", cancel, "quiet"));
    item.append(area, actions);
    queueMicrotask(() => {
      area.focus();
      area.setSelectionRange(area.value.length, area.value.length);
    });
    return item;
  }

  const body = document.createElement("p");
  body.className = "mine-body";
  body.textContent = comment.body;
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
  } else {
    if (comment.viewerCanUpdate) {
      actions.append(button("Edit", () => { Object.assign(manage, { editingId: comment.id, draft: null, confirmingId: null, notice: "" }); render(); }, "quiet"));
    }
    if (comment.viewerCanDelete) {
      actions.append(button("Delete", () => { stopEditing(); Object.assign(manage, { confirmingId: comment.id, notice: "" }); render(); }, "quiet"));
    }
  }
  item.append(actions);
  return item;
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

function stopEditing() {
  manage.editingId = null;
  manage.draft = null;
}

function currentBody(id) {
  return manage.comments.find((c) => c.id === id)?.body;
}

// Only on a real board page (app.js marks it); a bad board link has no panel.
if (els.toggle && document.body.dataset.board) startManage();
