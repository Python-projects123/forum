// GET /feed: every board's topics and replies in one list, for the home page's recent
// posts, topic pages, search and profiles. Read as the forum's GitHub App, cached a minute.
//   { boards: { slug: { topics, replies, url } }, posts: [{ id, board, topic, author, ... }] }
// `topic` is null for a topic and the topic's id for a reply.
import { SITE_ORIGIN } from "../lib/common.js";
import { FEED_CACHE_KEY, REPO, appGql } from "../lib/app.js";

const CATEGORY_ID = "DIC_kwDOWJTJuc4DM1BD"; // Announcements: where giscus keeps the boards

const POST = "id url createdAt lastEditedAt isMinimized bodyHTML bodyText author { login avatarUrl } reactions { totalCount }";

function shape(post, board, topic) {
  return {
    id: post.id,
    board,
    topic,
    url: post.url,
    createdAt: post.createdAt,
    editedAt: post.lastEditedAt,
    author: post.author ? { login: post.author.login, avatar: post.author.avatarUrl } : null,
    html: post.bodyHTML, // GitHub's own sanitised rendering of the Markdown
    text: post.bodyText,
    reactions: post.reactions.totalCount,
  };
}

async function buildFeed(env) {
  const [owner, name] = REPO.split("/");
  // 20 boards x 100 topics x 100 replies stays under GitHub's 500,000-node query limit.
  const data = await appGql(env, `query($owner: String!, $name: String!, $category: ID!) {
    repository(owner: $owner, name: $name) {
      discussions(first: 20, categoryId: $category) { nodes {
        title url
        comments(last: 100) { totalCount nodes {
          ${POST}
          replies(last: 100) { totalCount nodes { ${POST} } }
        } }
      } }
    }
  }`, { owner, name, category: CATEGORY_ID });

  const boards = {};
  const posts = [];
  for (const discussion of data.repository.discussions.nodes) {
    if (!discussion.title.startsWith("board:")) continue;
    const board = discussion.title.slice("board:".length);
    let replies = 0;
    for (const comment of discussion.comments.nodes) {
      replies += comment.replies.totalCount;
      if (comment.isMinimized) continue;
      posts.push({ ...shape(comment, board, null), replyCount: comment.replies.totalCount });
      for (const reply of comment.replies.nodes) {
        if (!reply.isMinimized) posts.push(shape(reply, board, comment.id));
      }
    }
    boards[board] = { topics: discussion.comments.totalCount, replies, url: discussion.url };
  }
  posts.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return { boards, posts, at: new Date().toISOString() };
}

export async function onRequestGet({ request, env, waitUntil }) {
  const key = new Request(FEED_CACHE_KEY);
  // ?fresh=1 (sent right after someone posts) skips the cache and rebuilds it.
  const cached = new URL(request.url).searchParams.has("fresh") ? null : await caches.default.match(key);
  if (cached) return cached;
  try {
    const body = JSON.stringify(await buildFeed(env));
    const response = new Response(body, {
      headers: { "Access-Control-Allow-Origin": SITE_ORIGIN, "Content-Type": "application/json", "Cache-Control": "public, max-age=60" },
    });
    waitUntil(caches.default.put(key, response.clone()));
    return response;
  } catch (error) {
    return new Response(JSON.stringify({ error: error.message }), {
      status: 502,
      headers: { "Access-Control-Allow-Origin": SITE_ORIGIN, "Content-Type": "application/json" },
    });
  }
}
