// POST /comments/reply { topic, body }: reply to a topic from its topic page.
// Posted with the visitor's own sign-in, so the reply is theirs on GitHub, exactly as
// if they'd replied in the comment box. Banned accounts and IPs are refused.
import { GITHUB, UA, banFor, bearer, clientIp, cors, githubUser, recordVisit, reply, SITE_ORIGIN } from "../../lib/common.js";
import { FEED_CACHE_KEY, REPO, appGql } from "../../lib/app.js";

const MAX_LENGTH = 20000;

export function onRequestOptions() {
  return new Response(null, { status: 204, headers: cors });
}

export async function onRequestPost({ request, env }) {
  if (request.headers.get("Origin") !== SITE_ORIGIN) return reply(403, { error: "Replying only works from the forum." });
  const token = bearer(request);
  const user = await githubUser(token);
  if (!user) return reply(401, { error: "Your sign-in expired. Log in again to reply." });
  if (await banFor(env, user.login, clientIp(request))) return reply(403, { error: "This account can't post." });

  const { topic, body } = await request.json().catch(() => ({}));
  const text = typeof body === "string" ? body.trim() : "";
  if (typeof topic !== "string" || !/^[A-Za-z0-9_=-]{4,100}$/.test(topic)) return reply(400, { error: "That isn't a topic." });
  if (!text) return reply(400, { error: "Write something first." });
  if (text.length > MAX_LENGTH) return reply(400, { error: `Replies can be up to ${MAX_LENGTH.toLocaleString("en")} characters.` });

  // Find the topic's discussion (as the app, so this works whoever is asking).
  const found = await appGql(env, `query($id: ID!) { node(id: $id) { ... on DiscussionComment {
    id replyTo { id } discussion { id title repository { nameWithOwner } }
  } } }`, { id: topic }).catch(() => null);
  const comment = found?.node;
  if (!comment?.discussion || comment.discussion.repository.nameWithOwner !== REPO || !comment.discussion.title.startsWith("board:")) {
    return reply(404, { error: "That topic doesn't exist anymore." });
  }

  // Post as the visitor. Replies to replies go under the topic, like the comment box does.
  const response = await fetch(`${GITHUB}/graphql`, {
    method: "POST",
    headers: { ...UA, Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      query: `mutation($discussion: ID!, $replyTo: ID!, $body: String!) {
        addDiscussionComment(input: { discussionId: $discussion, replyToId: $replyTo, body: $body }) { comment { id } }
      }`,
      variables: { discussion: comment.discussion.id, replyTo: comment.replyTo?.id || comment.id, body: text },
    }),
  });
  const result = await response.json().catch(() => ({}));
  if (result.errors || !response.ok) {
    return reply(502, { error: result.errors?.[0]?.message || `GitHub didn't accept the reply (${response.status}).` });
  }
  await caches.default.delete(new Request(FEED_CACHE_KEY));
  await recordVisit(env, user, request, "reply");
  return reply(200, { id: result.data.addDiscussionComment.comment.id });
}
