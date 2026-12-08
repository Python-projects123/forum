# Boards

A static forum hosted on GitHub Pages: https://python-projects123.github.io/forum

There's no server. Posts are stored in this repo's GitHub Discussions and shown on the site with [giscus](https://giscus.app). Visitors sign in with GitHub to post.

## How it works

- Each board is one discussion in the **Announcements** category, created when someone first posts on that board.
- A top-level comment is a topic. Replies to it are the thread.

## Add a board

Add a line to `BOARDS` in `boards.js`, then commit and push.

## Moderate

Use the repo's Discussions tab on GitHub. You can edit, hide or delete comments there, lock a discussion, or block a user.

## Editing and deleting comments

The giscus comment box can't edit or delete comments. Once a board has a post, its page shows an **Edit or delete your comments** link that opens the board's discussion on GitHub. There, people can use the ... menu on their own comments to edit or delete them.

## Boards

General, Help, Showcase, Off-topic and Cookie Empire. When you add a board in `boards.js`, also add its URL to `sitemap.xml`.

## Editing shortcuts

In the **Your comments** panel, Ctrl+Enter saves an edit and Escape cancels it. Leaving the page with an unsaved edit asks first.

## Moderation

- **Admin page:** `admin.html` (not linked from the site). Sign in as the forum owner to see every account that has posted or signed in, the IP addresses the sign-in helper has seen for each, and bans.
- **IP addresses** are only known for people who sign in to edit comments or upload images. Posting through the giscus box goes straight to giscus and GitHub, so those posts have no IP.
- **Ban account:** refuses their sign-in and uploads, and blocks them on GitHub (needs the app's "Block another user" permission) so they can't comment in your repos at all.
- **Ban IP:** refuses sign-in and uploads from that IP. It can't stop posting through giscus.
- **Delete anyone's comment:** signed in as the owner, the board panel lists every comment with Delete.
- Accounts and bans are stored in the Cloudflare KV namespace `FORUM_KV`.
