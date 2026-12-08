// "Ask" panel: the forum's assistant (Workers AI agent, via the helper's /chat).
// It looks things up with tools (shown as steps) and can draft replies and topics.
// Drafts appear as cards: nothing is posted until you press Post, as your own account.
// The conversation lasts for this tab's session.

(() => {
  const KEY = "forum_chat";
  const REOPEN = "forum_chat_reopen"; // set when "Log in to post" leaves the page
  const head = document.querySelector(".site-right") || document.querySelector(".site-head");
  if (!head) return;

  let messages = [];
  try { messages = JSON.parse(sessionStorage.getItem(KEY)) || []; } catch {}
  const save = () => sessionStorage.setItem(KEY, JSON.stringify(messages.slice(-20)));

  const el = (tag, props = {}, ...children) => {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children.flat().filter(Boolean));
    return node;
  };
  const boardName = (slug) => BOARDS.find((b) => b.slug === slug)?.name || slug;
  // The username when known; logged in at all is just having a token.
  const username = () => { try { return JSON.parse(localStorage.getItem("forum_user"))?.login || null; } catch { return null; } };
  const signedIn = () => Boolean(localStorage.getItem("forum_token"));

  // Where the visitor is, so "reply to this topic" works.
  function pageContext() {
    const params = new URLSearchParams(location.search);
    const page = location.pathname.split("/").pop();
    return {
      login: signedIn() ? username() : null,
      topicId: page === "topic.html" ? params.get("id") : null,
      topicTitle: page === "topic.html" ? document.getElementById("topic-title")?.textContent : null,
      board: page === "board.html" ? params.get("b") : document.body.dataset.board || null,
    };
  }

  // Plain text with web addresses turned into links. Never HTML from the model.
  function linked(text) {
    const parts = [];
    let last = 0;
    for (const match of text.matchAll(/https?:\/\/[^\s<>()"']+[^\s<>()"'.,!?;:]/g)) {
      if (match.index > last) parts.push(document.createTextNode(text.slice(last, match.index)));
      const sameSite = match[0].startsWith(location.origin);
      parts.push(el("a", { href: match[0], textContent: match[0].replace(/^https:\/\/python-projects123\.github\.io/, ""),
        ...(sameSite ? {} : { target: "_blank", rel: "noopener noreferrer nofollow" }) }));
      last = match.index + match[0].length;
    }
    if (last < text.length) parts.push(document.createTextNode(text.slice(last)));
    return parts;
  }

  // The panel
  const log = el("ol", { className: "chat-log" });
  log.setAttribute("aria-live", "polite");
  const input = el("textarea", { rows: 2, placeholder: "Ask, or tell it what to do", maxLength: 2000 });
  input.setAttribute("aria-label", "Your message");
  const send = el("button", { type: "submit", className: "primary", textContent: "Send" });
  const form = el("form", { className: "chat-form" }, input, send);
  const close = el("button", { type: "button", className: "quiet", textContent: "Close" });
  const clear = el("button", { type: "button", className: "quiet", textContent: "New chat" });
  const dialog = el("dialog", { className: "chat" },
    el("div", { className: "chat-head" },
      el("h2", { id: "chat-title", textContent: "Ask" }),
      el("div", { className: "chat-head-actions" }, clear, close)),
    el("p", { className: "chat-note meta", textContent: "An AI assistant that can search and read the forum, and draft posts for you to approve. It can be wrong." }),
    log, form);
  dialog.setAttribute("aria-labelledby", "chat-title");
  document.body.append(dialog);

  const open = el("button", { type: "button", className: "ask-button", textContent: "Ask" });
  open.setAttribute("aria-haspopup", "dialog");
  open.title = "Ask the forum assistant";
  head.prepend(open);

  // A draft waiting for approval: editable, posted only with the visitor's own token.
  function actionCard(action) {
    const isTopic = action.kind === "topic";
    const heading = isTopic ? `New topic in ${boardName(action.board)}` : `Reply to “${action.topicTitle}”`;
    const card = el("div", { className: "chat-action" }, el("p", { className: "chat-action-head" }, heading));

    if (action.status === "posted") {
      card.append(el("p", { className: "chat-action-done" }, "Posted. ", el("a", { href: action.link }, isTopic ? "Open the topic" : "See your reply")));
      return card;
    }
    if (action.status === "discarded") {
      card.append(el("p", { className: "meta" }, "Discarded."));
      return card;
    }

    const area = el("textarea", { rows: 6, value: action.body, maxLength: 20000 });
    area.setAttribute("aria-label", isTopic ? "Topic text: the first line is the title" : "Reply text");
    area.addEventListener("input", () => { action.body = area.value; save(); });
    const note = el("p", { className: "meta chat-action-note" });
    const post = el("button", { type: "button", className: "primary" });
    const discard = el("button", { type: "button", className: "quiet", textContent: "Discard" });
    post.textContent = signedIn() ? "Post" : "Log in to post";
    note.textContent = signedIn() ? `Posts as ${username() || "you"}. Edit it first if you like.`
      : "You need to log in before it can be posted. The draft is kept.";

    post.addEventListener("click", async () => {
      if (!signedIn()) { save(); sessionStorage.setItem(REOPEN, "1"); forumAuth.signIn(); return; }
      post.disabled = discard.disabled = true;
      post.textContent = "Posting…";
      try {
        const response = await fetch(`${AUTH_URL}/comments/${isTopic ? "topic" : "reply"}`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${localStorage.getItem("forum_token")}` },
          body: JSON.stringify(isTopic ? { board: action.board, body: area.value } : { topic: action.topic, body: area.value }),
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || `It didn't post (${response.status}).`);
        action.status = "posted";
        action.link = isTopic ? `topic.html?id=${encodeURIComponent(data.id)}` : `topic.html?id=${encodeURIComponent(action.topic)}#${data.id}`;
        save();
        if (typeof loadFeed === "function") loadFeed({ fresh: true }).catch(() => {});
        card.replaceWith(actionCard(action));
      } catch (error) {
        note.textContent = error.message;
        note.classList.add("chat-action-error");
        post.disabled = discard.disabled = false;
        post.textContent = "Try again";
      }
    });
    discard.addEventListener("click", () => { action.status = "discarded"; save(); card.replaceWith(actionCard(action)); });

    card.append(area, note, el("div", { className: "chat-action-buttons" }, post, discard));
    return card;
  }

  function bubble(message) {
    const item = el("li", { className: `chat-msg chat-${message.role}` },
      el("span", { className: "chat-who", textContent: message.role === "user" ? "You" : "Assistant" }));
    if (message.steps?.length) item.append(el("ul", { className: "chat-steps" }, message.steps.map((s) => el("li", {}, s))));
    if (message.action) item.append(actionCard(message.action));
    item.append(el("div", { className: "chat-text" }, linked(message.content || "")));
    return item;
  }
  function render() {
    log.replaceChildren(...(messages.length ? messages.map(bubble)
      : [el("li", { className: "chat-empty meta" },
        "Try: \"What's being talked about in Help?\", \"Summarize this topic\" or \"Start a topic in Showcase about my snake game\".")]));
    log.scrollTop = log.scrollHeight;
  }

  async function ask(question) {
    messages.push({ role: "user", content: question });
    const answer = { role: "assistant", content: "", steps: [] };
    messages.push(answer);
    render();
    let live = log.lastElementChild;
    const redraw = () => {
      const next = bubble(answer);
      if (!answer.content) {
        next.classList.add("chat-pending");
        next.querySelector(".chat-text").textContent = answer.steps.length ? "Working…" : "Thinking…";
      }
      live.replaceWith(next);
      live = next;
      log.scrollTop = log.scrollHeight;
    };
    redraw();
    send.disabled = true;
    try {
      const response = await fetch(`${AUTH_URL}/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: messages.slice(0, -1).map(({ role, content }) => ({ role, content })), context: pageContext() }),
      });
      if (!response.ok || !response.body) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.error || `The assistant didn't answer (${response.status}).`);
      }
      // Server-sent events: "data: {...}" lines (see auth/functions/chat.js).
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop();
        for (const line of lines) {
          if (!line.startsWith("data:")) continue;
          const data = line.slice(5).trim();
          if (data === "[DONE]") continue;
          let event;
          try { event = JSON.parse(data); } catch { continue; }
          if (event.type === "step") answer.steps.push(event.label);
          else if (event.type === "action") answer.action = event.action;
          else if (event.type === "text") answer.content = event.text;
          else if (event.type === "error") throw new Error(event.error);
          redraw();
        }
      }
      if (!answer.content.trim() && !answer.action) throw new Error("The assistant didn't answer. Try asking another way.");
    } catch (error) {
      messages.pop(); // drop the failed answer; keep the question so it can be re-sent
      live.classList.remove("chat-pending");
      live.classList.add("chat-error");
      live.querySelector(".chat-text").textContent = error.message;
    } finally {
      send.disabled = false;
      save();
      input.focus();
    }
  }

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const question = input.value.trim();
    if (!question || send.disabled) return;
    input.value = "";
    ask(question);
  });
  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); form.requestSubmit(); }
  });
  open.addEventListener("click", () => { render(); dialog.showModal(); input.focus(); });
  close.addEventListener("click", () => dialog.close());
  clear.addEventListener("click", () => { messages = []; save(); render(); input.focus(); });
  dialog.addEventListener("click", (event) => { if (event.target === dialog) dialog.close(); });
  // Back from logging in to post a draft: reopen the panel where it was.
  if (sessionStorage.getItem(REOPEN) && signedIn()) {
    addEventListener("load", () => { sessionStorage.removeItem(REOPEN); render(); dialog.showModal(); });
  }
})();
