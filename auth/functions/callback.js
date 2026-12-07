// GitHub sends the visitor back here with a one-time code. Trade it (with the secret,
// which never leaves Cloudflare) for a token, then hand the token to the forum page
// in the URL fragment, which browsers never send to any server.
import { banFor, clientIp, githubUser, recordVisit } from "../lib/common.js";

const SITE = "https://python-projects123.github.io/forum/";

function fail(message) {
  return new Response(`Sign-in failed: ${message.replace(/\.$/, "")}. Go back to the forum and try again.`, {
    status: 400,
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
}

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");

  const cookie = (request.headers.get("Cookie") || "")
    .split(/;\s*/)
    .find((c) => c.startsWith("forum_oauth="));
  if (!code || !state || !cookie) return fail("the sign-in link expired");

  const value = cookie.slice("forum_oauth=".length);
  const dot = value.indexOf(".");
  const expectedState = value.slice(0, dot);
  const back = decodeURIComponent(value.slice(dot + 1));
  if (state !== expectedState || !back.startsWith(SITE)) return fail("the sign-in request didn't match");

  const response = await fetch("https://github.com/login/oauth/access_token", {
    method: "POST",
    headers: { Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify({
      client_id: env.CLIENT_ID,
      client_secret: env.CLIENT_SECRET,
      code,
      redirect_uri: `${url.origin}/callback`,
    }),
  });
  const data = await response.json();
  if (!data.access_token) return fail(data.error_description || "GitHub didn't return a token");

  // Banned accounts and IPs can't sign in. Everyone else is recorded for moderation.
  const user = await githubUser(data.access_token);
  if (!user) return fail("GitHub didn't say who you are");
  if (await banFor(env, user.login, clientIp(request))) {
    return new Response("This account can't sign in to the forum.", {
      status: 403,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }
  await recordVisit(env, user, request, "sign-in");

  const destination = new URL(back);
  destination.hash = `forum_token=${data.access_token}`;
  return new Response(null, {
    status: 302,
    headers: {
      Location: destination.toString(),
      "Set-Cookie": "forum_oauth=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0",
    },
  });
}
