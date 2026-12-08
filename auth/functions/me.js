// GET /me: the signed-in visitor's GitHub name and avatar, for the site's top bar.
import { bearer, cors, githubUser, reply } from "../lib/common.js";

export function onRequestOptions() {
  return new Response(null, { status: 204, headers: cors });
}

export async function onRequestGet({ request }) {
  const user = await githubUser(bearer(request));
  if (!user) return reply(401, { error: "Not signed in." });
  return reply(200, { login: user.login, avatar: user.avatar_url });
}
