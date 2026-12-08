// POST /comments/topic { board, body }: start a topic on a board (used by the assistant
// after the visitor approves it). Posted with the visitor's own sign-in, exactly like
// writing in the board's comment box: a top-level comment on the board's discussion.
import { GITHUB, UA, banFor, bearer, clientIp, cors, githubUser, recordVisit, reply, SITE_ORIGIN } from "../../lib/common.js";
import { FEED_CACHE_KEY, REPO, appGql } from "../../lib/app.js";
import { BOARD_SLUGS, CATEGORY_ID } from "../../lib/feed.js";

const MAX_LENGTH = 20000;

export function onRequestOptions() {
  return new Response(null, { status: 204, headers: cors });
}

// The board's discussion ("board:<slug>" in the giscus category), created if it's new.
async function boardDiscussion(env, slug) {
  const [owner, name] = REPO.split("/");
  const title = `board:${slug}`;
  const found = await appGql(env, `query($q: String!) { search(type: DISCUSSION, query: $q, first: 10) {
    nodes { ... on Discussion { id title category { id } } } } }`, { q: `repo:${REPO} in:title "${title}"` });
  const existing = found.search.nodes.find((d) => d?.title === title && d.category?.id === CATEGORY_ID);
  if (existing) return existing.id;
  const repo = await appGql(env, `query($owner: String!, $name: String!) { repository(owner: $owner, name: $name) { id } }`, { owner, name });
  const created = await appGql(env, `mutation($repo: ID!, $category: ID!, $title: String!, $body: String!) {
    createDiscussion(input: { repositoryId: $repo, categoryId: $category, title: $title, body: $body }) { discussion { id } } }`,
  { repo: repo.repository.id, category: CATEGORY_ID, title, body: `Topics for the ${slug} board.` });
  return created.createDiscussion.discussion.id;
}

export async function onRequestPost({ request, env }) {
  if (request.headers.get("Origin") !== SITE_ORIGIN) return reply(403, { error: "Posting only works from the forum." });
  const token = bearer(request);
  const user = await githubUser(token);
  if (!user) return reply(401, { error: "Log in to start a topic." });
  if (await banFor(env, user.login, clientIp(request))) return reply(403, { error: "This account can't post." });

  const { board, body } = await request.json().catch(() => ({}));
  const text = typeof body === "string" ? body.trim() : "";
  if (!BOARD_SLUGS.includes(board)) return reply(400, { error: "That board doesn't exist." });
  if (!text) return reply(400, { error: "Write something first." });
  if (text.length > MAX_LENGTH) return reply(400, { error: `Topics can be up to ${MAX_LENGTH.toLocaleString("en")} characters.` });

  let discussion;
  try {
    discussion = await boardDiscussion(env, board);
  } catch (error) {
    return reply(502, { error: `Couldn't find the board: ${error.message}` });
  }
  const response = await fetch(`${GITHUB}/graphql`, {
    method: "POST",
    headers: { ...UA, Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      query: `mutation($discussion: ID!, $body: String!) {
        addDiscussionComment(input: { discussionId: $discussion, body: $body }) { comment { id } } }`,
      variables: { discussion, body: text },
    }),
  });
  const result = await response.json().catch(() => ({}));
  if (result.errors || !response.ok) {
    return reply(502, { error: result.errors?.[0]?.message || `GitHub didn't accept the topic (${response.status}).` });
  }
  await caches.default.delete(new Request(FEED_CACHE_KEY));
  await recordVisit(env, user, request, "topic");
  return reply(200, { id: result.data.addDiscussionComment.comment.id });
}
