// Formatting toolbar for reply and edit boxes. Posts are Markdown (GitHub renders them),
// so each button wraps the selection in Markdown. Ctrl+B, Ctrl+I and Ctrl+K work too.

function addToolbar(area) {
  // Wrap the selection (or a placeholder, left selected so you can type over it).
  function wrap(before, after = before, placeholder = "text") {
    const { selectionStart: start, selectionEnd: end, value } = area;
    const chosen = value.slice(start, end) || placeholder;
    area.setRangeText(`${before}${chosen}${after}`, start, end, "end");
    area.setSelectionRange(start + before.length, start + before.length + chosen.length);
    done();
  }
  // Put a prefix at the start of every selected line (quotes, lists).
  function prefixLines(prefix) {
    const { selectionStart: start, selectionEnd: end, value } = area;
    const lineStart = value.lastIndexOf("\n", start - 1) + 1;
    const block = value.slice(lineStart, end) || "text";
    const lines = block.split("\n").map((line, i) => (typeof prefix === "function" ? prefix(i) : prefix) + line).join("\n");
    area.setRangeText(lines, lineStart, Math.max(end, lineStart), "select");
    done();
  }
  function codeBlock() {
    const { selectionStart: start, selectionEnd: end, value } = area;
    const before = start > 0 && value[start - 1] !== "\n" ? "\n" : "";
    wrap(`${before}\`\`\`\n`, "\n```\n", "code");
  }
  function link() {
    const { selectionStart: start, selectionEnd: end, value } = area;
    const text = value.slice(start, end) || "link text";
    area.setRangeText(`[${text}](https://)`, start, end, "end");
    const urlAt = start + text.length + 3; // inside the brackets, after "https://"
    area.setSelectionRange(urlAt, urlAt + "https://".length);
    done();
  }
  function done() {
    area.focus();
    area.dispatchEvent(new Event("input", { bubbles: true })); // keeps drafts in sync
  }

  const tools = [
    ["B", "Bold (Ctrl+B)", "tb-bold", () => wrap("**")],
    ["I", "Italic (Ctrl+I)", "tb-italic", () => wrap("_")],
    ["`code`", "Inline code", "tb-code", () => wrap("`", "`", "code")],
    ["Code block", "Code block", "", codeBlock],
    ["Link", "Link (Ctrl+K)", "", link],
    ["Quote", "Quote", "", () => prefixLines("> ")],
    ["List", "Bulleted list", "", () => prefixLines("- ")],
    ["1. List", "Numbered list", "", () => prefixLines((i) => `${i + 1}. `)],
  ];
  const bar = document.createElement("div");
  bar.className = "toolbar";
  bar.setAttribute("role", "toolbar");
  bar.setAttribute("aria-label", "Formatting");
  for (const [label, title, className, action] of tools) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = label;
    button.title = title;
    button.setAttribute("aria-label", title);
    if (className) button.className = className;
    button.addEventListener("mousedown", (event) => event.preventDefault()); // keep the selection
    button.addEventListener("click", action);
    bar.append(button);
  }
  area.addEventListener("keydown", (event) => {
    if (!(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey) return;
    const key = event.key.toLowerCase();
    if (key === "b") { event.preventDefault(); wrap("**"); }
    if (key === "i") { event.preventDefault(); wrap("_"); }
    if (key === "k") { event.preventDefault(); link(); }
  });
  area.before(bar);
  return bar;
}
