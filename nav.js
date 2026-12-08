// The row of tabs under the top bar: Latest, every board, then Members, Search, Changelog.
// Scrolls sideways on narrow screens. forum.js calls markTab() on topic pages, where the
// board is only known once the topic has loaded.

const boardTabs = (() => {
  const base = new URL(".", document.currentScript.src); // the site root, even on the 404 page
  const link = (path) => new URL(path, base).href;
  const here = location.pathname.split("/").pop() || "index.html";
  const params = new URLSearchParams(location.search);

  const tabs = [
    { key: "latest", label: "Latest", href: link("./") },
    ...BOARDS.map((b) => ({ key: `board:${b.slug}`, label: b.name, href: link(`board.html?b=${encodeURIComponent(b.slug)}`) })),
  ];
  const pages = [
    { key: "members", label: "Members", href: link("members.html") },
    { key: "search", label: "Search", href: link("search.html") },
    { key: "changelog", label: "Changelog", href: link("changelog.html") },
  ];

  const current = {
    "index.html": "latest",
    "board.html": `board:${params.get("b")}`,
    "members.html": "members",
    "user.html": "members",
    "search.html": "search",
    "changelog.html": "changelog",
  }[here];

  const nav = document.createElement("nav");
  nav.className = "board-tabs";
  nav.setAttribute("aria-label", "Boards and pages");
  const row = document.createElement("div");
  row.className = "tabs-row";
  const make = ({ key, label, href }, className) => {
    const a = document.createElement("a");
    a.href = href;
    a.textContent = label;
    a.dataset.key = key;
    if (className) a.className = className;
    return a;
  };
  row.append(...tabs.map((t) => make(t, "tab")));
  const sep = document.createElement("span");
  sep.className = "tabs-gap";
  row.append(sep, ...pages.map((p) => make(p, "tab tab-page")));
  nav.append(row);
  document.querySelector(".site-head")?.after(nav);

  function markTab(key) {
    for (const a of row.querySelectorAll("a")) {
      if (a.dataset.key === key) a.setAttribute("aria-current", "page");
      else a.removeAttribute("aria-current");
    }
    const active = row.querySelector('[aria-current="page"]');
    // On phones, bring the active tab into view.
    if (active && row.scrollWidth > row.clientWidth) row.scrollLeft = active.offsetLeft - 24;
  }
  if (current) markTab(current);
  return { markTab };
})();
