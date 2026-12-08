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
    "data-theme": forumTheme.giscusTheme(forumTheme.current()),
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

if (document.getElementById("thread")) renderBoard();
