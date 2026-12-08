// "Ask" panel: a chat with the forum's assistant (Workers AI, via the helper's /chat).
// Answers stream in as they're written. The conversation lasts for this tab's session.

(() => {
  const KEY = "forum_chat";
  const head = document.querySelector(".site-right") || document.querySelector(".site-head");
  if (!head) return;

  let messages = [];
  try { messages = JSON.parse(sessionStorage.getItem(KEY)) || []; } catch {}
  const save = () => sessionStorage.setItem(KEY, JSON.stringify(messages.slice(-20)));

  const el = (tag, props = {}, ...children) => {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children.filter(Boolean));
    return node;
  };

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
  const input = el("textarea", { rows: 2, placeholder: "Ask about the forum, or a coding question", maxLength: 2000 });
  input.setAttribute("aria-label", "Your question");
  const send = el("button", { type: "submit", className: "primary", textContent: "Send" });
  const form = el("form", { className: "chat-form" }, input, send);
  const close = el("button", { type: "button", className: "quiet", textContent: "Close" });
  const clear = el("button", { type: "button", className: "quiet", textContent: "New chat" });
  const dialog = el("dialog", { className: "chat" },
    el("div", { className: "chat-head" },
      el("h2", { id: "chat-title", textContent: "Ask" }),
      el("div", { className: "chat-head-actions" }, clear, close)),
    el("p", { className: "chat-note meta", textContent: "Answers come from an AI model and can be wrong. It can't see private messages or post for you." }),
    log, form);
  dialog.setAttribute("aria-labelledby", "chat-title");
  document.body.append(dialog);

  const open = el("button", { type: "button", className: "ask-button", textContent: "Ask" });
  open.setAttribute("aria-haspopup", "dialog");
  open.title = "Ask the forum assistant";
  head.prepend(open);

  function bubble(message) {
    const body = el("div", { className: "chat-text" }, ...linked(message.content));
    return el("li", { className: `chat-msg chat-${message.role}` },
      el("span", { className: "chat-who", textContent: message.role === "user" ? "You" : "Assistant" }), body);
  }
  function render() {
    log.replaceChildren(...(messages.length ? messages.map(bubble)
      : [el("li", { className: "chat-empty meta" }, "Try: \"Where do I ask a Python question?\" or \"What's new on the forum?\"")]));
    log.scrollTop = log.scrollHeight;
  }

  async function ask(question) {
    messages.push({ role: "user", content: question });
    const answer = { role: "assistant", content: "" };
    messages.push(answer);
    render();
    const live = log.lastElementChild;
    const text = live.querySelector(".chat-text");
    live.classList.add("chat-pending");
    text.textContent = "Thinking…";
    send.disabled = true;
    try {
      const response = await fetch(`${AUTH_URL}/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: messages.slice(0, -1) }),
      });
      if (!response.ok || !response.body) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.error || `The assistant didn't answer (${response.status}).`);
      }
      // Server-sent events: "data: {...}" lines. Each chunk has the new text in `response`.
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
          const data = line.trim().replace(/^data:\s*/, "");
          if (!line.trim().startsWith("data:") || data === "[DONE]") continue;
          try {
            const chunk = JSON.parse(data);
            answer.content += chunk.response ?? chunk.choices?.[0]?.delta?.content ?? "";
          } catch {}
        }
        live.classList.remove("chat-pending");
        text.replaceChildren(...linked(answer.content));
        log.scrollTop = log.scrollHeight;
      }
      if (!answer.content.trim()) throw new Error("The assistant didn't answer. Try asking another way.");
      text.replaceChildren(...linked(answer.content));
    } catch (error) {
      messages.pop(); // drop the empty answer; keep the question so it can be re-sent
      live.classList.remove("chat-pending");
      live.classList.add("chat-error");
      text.textContent = error.message;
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
  // Click on the dimmed area outside the panel closes it.
  dialog.addEventListener("click", (event) => { if (event.target === dialog) dialog.close(); });
})();
