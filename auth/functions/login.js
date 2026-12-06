// Starts "Sign in with GitHub": sends the visitor to GitHub to approve the forum's GitHub App.
const SITE = "https://python-projects123.github.io/forum/";

export function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const back = url.searchParams.get("return") || SITE;
  if (!back.startsWith(SITE)) {
    return new Response("Sign-in can only return to the forum.", { status: 400 });
  }

  const state = crypto.randomUUID();
  const github = new URL("https://github.com/login/oauth/authorize");
  github.searchParams.set("client_id", env.CLIENT_ID);
  github.searchParams.set("redirect_uri", `${url.origin}/callback`);
  github.searchParams.set("state", state);

  return new Response(null, {
    status: 302,
    headers: {
      Location: github.toString(),
      "Set-Cookie": `forum_oauth=${state}.${encodeURIComponent(back)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=600`,
    },
  });
}
