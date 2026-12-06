// Forum configuration.
// To add a board: add a line here, create a GitHub label with the same slug,
// and add a matching file in .github/ISSUE_TEMPLATE/.

const FORUM = {
  name: "Forum",
  repo: "Python-projects123/forum",
};

const BOARDS = [
  { slug: "general",   name: "General",   color: "#3b6fd8", description: "Anything that doesn't fit somewhere else." },
  { slug: "help",      name: "Help",      color: "#2f9e74", description: "Ask a question, get an answer." },
  { slug: "showcase",  name: "Showcase",  color: "#d9822b", description: "Share something you made." },
  { slug: "off-topic", name: "Off-topic", color: "#8a5cc7", description: "Games, music, whatever's on your mind." },
];
