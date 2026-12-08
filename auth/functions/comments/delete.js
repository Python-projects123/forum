// POST /comments/delete { id }: delete a comment. Its author can delete it, and the
// forum owner can delete anyone's. Done as the forum's GitHub App, so it doesn't
// depend on the visitor's own token permissions.
import { banFor, bearer, clientIp, cors, githubUser, reply, SITE_ORIGIN } from "../../lib/common.js";
import { FEED_CACHE_KEY, appGql, deleteDiscussionComment } from "../../lib/app.js";

export function onRequestOptions() {
  return new Response(null, { status: 204, headers: cors });
}

export async function onRequestPost({ request, env }) {
  if (request.headers.get("Origin") !== SITE_ORIGIN) return reply(403, { error: "Deleting only works from the forum." });
  const user = await githubUser(bearer(request));
  if (!user) return reply(401, { error: "Your sign-in expired. Sign in again." });
  const isOwner = user.login.toLowerCase() === env.ADMIN_LOGIN.toLowerCase();
  if (!isOwner && (await banFor(env, user.login, clientIp(request)))) return reply(403, { error: "This account can't change comments." });

  const { id } = await request.json().catch(() => ({}));
  if (typeof id !== "string" || !/^[A-Za-z0-9_=-]{4,100}$/.test(id)) return reply(400, { error: "That isn't a comment." });

  try {
    const data = await appGql(env, `query($id: ID!) { node(id: $id) {
      ... on DiscussionComment { author { login } discussion { repository { nameWithOwner } } }
    } }`, { id });
    const comment = data.node;
    if (!comment?.discussion || comment.discussion.repository.nameWithOwner.toLowerCase() !== "python-projects123/forum") {
      return reply(404, { error: "That comment doesn't exist anymore." });
    }
    const isAuthor = comment.author?.login.toLowerCase() === user.login.toLowerCase();
    if (!isAuthor && !isOwner) return reply(403, { error: "You can only delete your own comments." });
    await deleteDiscussionComment(env, id);
    await caches.default.delete(new Request(FEED_CACHE_KEY));
    return reply(200, { ok: true });
  } catch (error) {
    if (/could not resolve/i.test(error.message)) return reply(404, { error: "That comment doesn't exist anymore." });
    return reply(502, { error: error.message });
  }
}
