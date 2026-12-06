# Forum

A static forum hosted on GitHub Pages: https://python-projects123.github.io/forum

There's no server. Threads are GitHub Issues in this repo, and the site reads them through GitHub's public API. Visitors sign in with GitHub to post.

## How it works

- **Boards** are issue labels (`general`, `help`, `showcase`, `off-topic`).
- **Threads** are issues. "New thread" opens a GitHub issue template that applies the board's label.
- **Replies** are issue comments, posted from the thread page with [utterances](https://utteranc.es).
- Pages: `index.html` (boards), `index.html?b=help` (thread list), `index.html?t=12` (thread).

Reading without signing in is limited by GitHub to 60 API requests an hour per visitor. The site caches responses for a minute to stay well under it.

## Add a board

1. Add a line to `BOARDS` in `boards.js`.
2. Create a label with the same slug: `gh label create <slug> --color <hex>`.
3. Copy one of the files in `.github/ISSUE_TEMPLATE/`, renaming it and changing its `labels`.

## Moderate

Use the repo's Issues tab. Close an issue to remove a thread from the site, lock it to stop replies, or block a user from your account settings.
