function renderBoardList() {
  const list = document.getElementById("boards");
  for (const board of BOARDS) {
    const item = document.createElement("li");
    const link = document.createElement("a");
    link.href = `board.html?b=${encodeURIComponent(board.slug)}`;

    const name = document.createElement("span");
    name.className = "name";
    name.textContent = board.name;

    const description = document.createElement("span");
    description.className = "meta";
    description.textContent = board.description;

    const text = document.createElement("span");
    text.className = "board-text";
    text.append(name, description);

    const activity = document.createElement("span");
    activity.className = "meta activity";
    activity.dataset.slug = board.slug;

    link.append(text, activity);
    item.append(link);
    list.append(item);
  }
  loadActivity(list);
}

const relativeTime = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;

function ago(iso) {
  const seconds = (new Date(iso) - Date.now()) / 1000;
  const units = [["year", 31536000], ["month", 2592000], ["week", 604800], ["day", 86400], ["hour", 3600], ["minute", 60]];
  for (const [unit, size] of units) {
    if (Math.abs(seconds) >= size) return relativeTime.format(Math.round(seconds / size), unit);
  }
  return "just now";
}

// Post counts and last activity, from the sign-in helper. If it's unreachable the rows stay as they are.
async function loadActivity(list) {
  try {
    const response = await fetch(`${AUTH_URL}/stats?b=${BOARDS.map((b) => b.slug).join(",")}`);
    if (!response.ok) return;
    const stats = await response.json();
    for (const span of list.querySelectorAll(".activity")) {
      const s = stats[span.dataset.slug];
      span.textContent = s?.topics
        ? [count(s.topics, "topic", "topics"), count(s.replies, "reply", "replies"), s.last && `active ${ago(s.last)}`].filter(Boolean).join(" · ")
        : "No posts yet";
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
