// Forum configuration. Add a board by adding one line to BOARDS.
// Each board is stored as one GitHub Discussion, created on its first post.

// Site name, used in page titles.
const SITE_NAME = "Boards";

const BOARDS = [
  { slug: "general",   name: "General",   description: "Anything that doesn't fit somewhere else." },
  { slug: "help",      name: "Help",      description: "Ask a question, get an answer." },
  { slug: "showcase",  name: "Showcase",  description: "Share something you made." },
  { slug: "off-topic", name: "Off-topic", description: "Games, music, whatever's on your mind." },
  { slug: "cookie-empire", name: "Cookie Empire", description: "Strategies, progress and ideas for Cookie Empire." },
];

const GISCUS = {
  repo: "Python-projects123/forum",
  repoId: "R_kgDOWJTJuQ",
  category: "Announcements",
  categoryId: "DIC_kwDOWJTJuc4DM1BD",
};

// Sign-in helper for editing and deleting comments (Cloudflare Pages project in auth/).
const AUTH_URL = "https://forum-auth.pages.dev";

// The forum owner: sees everyone's comments in the panel and can use admin.html.
const ADMIN_LOGIN = "Python-projects123";
