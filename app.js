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

    link.append(name, description);
    item.append(link);
    list.append(item);
  }
}

function renderBoard() {
  const slug = new URLSearchParams(location.search).get("b");
  const board = BOARDS.find((b) => b.slug === slug);
  const title = document.getElementById("board-name");
  const description = document.getElementById("board-description");

  if (!board) {
    title.textContent = "Board not found";
    description.textContent = "That board doesn't exist.";
    return;
  }

  document.title = `${board.name} · Forum`;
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
    "data-theme": "dark_dimmed",
    "data-lang": "en",
  };
  for (const [key, value] of Object.entries(attributes)) {
    script.setAttribute(key, value);
  }
  document.getElementById("thread").append(script);
  showManageLink();
}

// giscus can't edit or delete comments itself, so link to the board's
// GitHub discussion, where people can edit or delete their own comments.
// giscus only sends this metadata once the board has at least one post.
function showManageLink() {
  const manage = document.getElementById("manage");
  window.addEventListener("message", (event) => {
    if (event.origin !== "https://giscus.app") return;
    const discussion = event.data?.giscus?.discussion;
    if (!discussion?.url) return;
    manage.href = discussion.url;
    manage.hidden = false;
  });
}

if (document.getElementById("boards")) renderBoardList();
if (document.getElementById("thread")) renderBoard();
