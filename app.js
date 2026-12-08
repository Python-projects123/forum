// Home page: the board index. Counts fill in once the sign-in helper answers.
function renderBoardList() {
  const list = document.getElementById("boards");
  const head = document.createElement("li");
  head.className = "board-head";
  head.setAttribute("aria-hidden", "true");
  for (const text of ["Board", "Topics", "Replies", "Last post"]) {
    const cell = document.createElement("span");
    cell.textContent = text;
    head.append(cell);
  }
  list.append(head);

  for (const board of BOARDS) {
    const item = document.createElement("li");
    const link = document.createElement("a");
    link.href = `board.html?b=${encodeURIComponent(board.slug)}`;
    link.dataset.slug = board.slug;

    const text = document.createElement("span");
    text.className = "board-text";
    const name = document.createElement("span");
    name.className = "name";
    name.textContent = board.name;
    const description = document.createElement("span");
    description.className = "meta";
    description.textContent = board.description;
    text.append(name, description);

    // Each count carries its unit for screen readers and narrow screens; wide screens show the column heading instead.
    const cell = (className) => {
      const span = document.createElement("span");
      span.className = `stat ${className}`;
      return span;
    };
    link.append(text, cell("topics"), cell("replies"), cell("last"));
    item.append(link);
    list.append(item);
  }
  loadActivity(list);
}

const relativeTime = new Intl.RelativeTimeFormat("en", { numeric: "auto" });

function ago(iso) {
  const seconds = (new Date(iso) - Date.now()) / 1000;
  const units = [["year", 31536000], ["month", 2592000], ["week", 604800], ["day", 86400], ["hour", 3600], ["minute", 60]];
  for (const [unit, size] of units) {
    if (Math.abs(seconds) >= size) return relativeTime.format(Math.round(seconds / size), unit);
  }
  return "just now";
}

function fillCount(span, n, one, many) {
  const number = document.createElement("span");
  number.textContent = n.toLocaleString("en");
  const unit = document.createElement("span");
  unit.className = "unit";
  unit.textContent = ` ${n === 1 ? one : many}`;
  span.replaceChildren(number, unit);
}

// Post counts and last activity, from the sign-in helper. If it's unreachable the columns stay empty.
async function loadActivity(list) {
  try {
    const response = await fetch(`${AUTH_URL}/stats?b=${BOARDS.map((b) => b.slug).join(",")}`);
    if (!response.ok) return;
    const stats = await response.json();
    for (const link of list.querySelectorAll("a[data-slug]")) {
      const s = stats[link.dataset.slug] || { topics: 0, replies: 0, last: null };
      fillCount(link.querySelector(".topics"), s.topics, "topic", "topics");
      fillCount(link.querySelector(".replies"), s.replies, "reply", "replies");
      link.classList.toggle("no-posts", !s.topics);
      const last = link.querySelector(".last");
      last.textContent = s.topics && s.last ? ago(s.last) : "No posts yet";
      if (s.last) last.title = new Date(s.last).toLocaleString("en");
    }
  } catch {}
}

function renderBoard() {
  const slug = new URLSearchParams(location.search).get("b");
  const board = BOARDS.find((b) => b.slug === slug);
  const title = document.getElementById("board-name");
  const description = document.getElementById("board-description");

  if (!board) {
    document.title = `Board not found · ${SITE_NAME}`;
    title.textContent = "Board not found";
    description.textContent = "That board doesn't exist. Go back to all boards to pick another.";
    document.querySelector(".board-bar")?.remove();
    document.getElementById("mine")?.remove();
    return;
  }

  document.body.dataset.board = board.slug;
  document.title = `${board.name} · ${SITE_NAME}`;
  document.querySelector('meta[name="description"]')?.setAttribute("content", `${board.name}: ${board.description}`);
  title.textContent = board.name;
  description.textContent = board.description;

  const script = document.createElement("script");
  script.src = "https://giscus.app/client.js";
  script.async = true;
  script.crossOrigin = "anonymous";
  const attributes = {
    "data-repo": GISCUS.repo,
    "data-repo-id": GISCUS.repoId,
    "data-category": GISCUS.category,
    "data-category-id": GISCUS.categoryId,
    "data-mapping": "specific",
    "data-term": `board:${board.slug}`,
    "data-strict": "1",
    "data-reactions-enabled": "1",
    "data-emit-metadata": "1",
    "data-input-position": "top",
    "data-theme": new URL("giscus-theme.css", location.href).href,
    "data-lang": "en",
  };
  for (const [key, value] of Object.entries(attributes)) {
    script.setAttribute(key, value);
  }
  document.getElementById("thread").append(script);
  sweepBanned(board.slug);
}

// Ask the helper to remove any comments by banned accounts; reload the comments if it did.
async function sweepBanned(slug) {
  try {
    const response = await fetch(`${AUTH_URL}/sweep?b=${encodeURIComponent(slug)}`);
    const { removed } = await response.json();
    const frame = document.querySelector("iframe.giscus-frame");
    if (removed > 0 && frame) frame.src = frame.src;
  } catch {}
}

if (document.getElementById("boards")) renderBoardList();
if (document.getElementById("thread")) renderBoard();
