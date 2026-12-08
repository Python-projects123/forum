// Acting as the forum's GitHub App: a short-lived JWT signed with the app's private key,
// traded for an installation token on the forum repo.
import { GITHUB, UA } from "./common.js";

export const REPO = "Python-projects123/forum";
export const FEED_CACHE_KEY = "https://forum-auth.pages.dev/feed"; // /feed's cache entry; cleared after posting

export function base64(bytes) {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

const b64url = (bytes) => base64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const b64urlText = (text) => b64url(new TextEncoder().encode(text));

// GitHub App authentication: a short-lived JWT signed with the app's private key,
// traded for an installation token that can write to the repo.
export async function appJwt(env) {
  const pem = env.APP_PRIVATE_KEY.replace(/-----[^-]+-----/g, "").replace(/\s+/g, "");
  const der = Uint8Array.from(atob(pem), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey(
    "pkcs8", der, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"],
  );
  const now = Math.floor(Date.now() / 1000);
  const data = `${b64urlText(JSON.stringify({ alg: "RS256", typ: "JWT" }))}.${b64urlText(
    JSON.stringify({ iat: now - 60, exp: now + 540, iss: env.APP_ID }),
  )}`;
  const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(data));
  return `${data}.${b64url(new Uint8Array(signature))}`;
}

export async function installationToken(env) {
  const jwt = await appJwt(env);
  const headers = { ...UA, Authorization: `Bearer ${jwt}` };
  const installation = await fetch(`${GITHUB}/repos/${REPO}/installation`, { headers });
  if (!installation.ok) throw new Error("The forum's GitHub App isn't installed on the repository");
  const { id } = await installation.json();
  const tokenResponse = await fetch(`${GITHUB}/app/installations/${id}/access_tokens`, { method: "POST", headers });
  if (!tokenResponse.ok) throw new Error("GitHub refused the app's access");
  const { token, permissions } = await tokenResponse.json();
  return { token, permissions, id };
}


// GraphQL as the app (Discussions: write is granted on the installation).
let cached = null;
export async function appGql(env, query, variables = {}) {
  if (!cached || cached.expires < Date.now()) {
    const { token } = await installationToken(env);
    cached = { token, expires: Date.now() + 50 * 60 * 1000 };
  }
  const response = await fetch(`${GITHUB}/graphql`, {
    method: "POST",
    headers: { ...UA, Authorization: `Bearer ${cached.token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ query, variables }),
  });
  const result = await response.json().catch(() => ({}));
  if (result.errors) throw new Error(result.errors[0].message);
  if (!response.ok) throw new Error(`GitHub error ${response.status}`);
  return result.data;
}

export const deleteDiscussionComment = (env, id) =>
  appGql(env, `mutation($id: ID!) { deleteDiscussionComment(input: { id: $id }) { comment { id } } }`, { id });

// Banned GitHub logins: banned accounts, plus accounts seen signing in from a banned IP.
// Kept in one KV key, rebuilt whenever a ban changes, so reading it is cheap.
export async function bannedLogins(env) {
  return new Set((await env.FORUM_KV.get("ban-index", "json")) || []);
}

async function listKeys(env, prefix) {
  const names = [];
  let cursor;
  do {
    const page = await env.FORUM_KV.list({ prefix, cursor });
    names.push(...page.keys.map((k) => k.name));
    cursor = page.list_complete ? null : page.cursor;
  } while (cursor);
  return names;
}

// `change` is the ban just added or lifted: KV lists can lag a minute behind writes.
export async function rebuildBanIndex(env, change) {
  const banKeys = new Set(await listKeys(env, "ban:"));
  const changed = `ban:${change.type}:${change.value}`;
  if (change.lifted) banKeys.delete(changed); else banKeys.add(changed);
  const logins = new Set([...banKeys].filter((k) => k.startsWith("ban:login:")).map((k) => k.slice("ban:login:".length)));
  const ips = new Set([...banKeys].filter((k) => k.startsWith("ban:ip:")).map((k) => k.slice("ban:ip:".length)));
  if (ips.size) {
    for (const key of await listKeys(env, "user:")) {
      const user = await env.FORUM_KV.get(key, "json");
      if (user?.ips?.some((entry) => ips.has(entry.ip))) logins.add(user.login.toLowerCase());
    }
  }
  logins.delete(env.ADMIN_LOGIN.toLowerCase()); // never sweep the owner, even if they share a banned IP
  await env.FORUM_KV.put("ban-index", JSON.stringify([...logins]));
  return logins;
}

// Delete every comment and reply by a banned login on the given boards (all boards when slugs is empty).
export async function sweepBoards(env, slugs = []) {
  const banned = await bannedLogins(env);
  if (!banned.size) return 0;
  const [owner, name] = REPO.split("/");
  const data = await appGql(env, `query($owner: String!, $name: String!) {
    repository(owner: $owner, name: $name) {
      discussions(first: 20, orderBy: { field: UPDATED_AT, direction: DESC }) { nodes { title comments(first: 100) { nodes {
        id author { login } replies(first: 100) { nodes { id author { login } } }
      } } } }
    }
  }`, { owner, name });
  const wanted = new Set(slugs.map((s) => `board:${s}`));
  const doomed = [];
  for (const discussion of data.repository.discussions.nodes) {
    if (!discussion.title.startsWith("board:") || (wanted.size && !wanted.has(discussion.title))) continue;
    for (const comment of discussion.comments.nodes) {
      const isBanned = (post) => post.author && banned.has(post.author.login.toLowerCase());
      if (isBanned(comment)) doomed.push(comment.id); // a deleted topic with replies is blanked; the feed hides it
      else doomed.push(...comment.replies.nodes.filter(isBanned).map((r) => r.id));
    }
  }
  for (const id of doomed) await deleteDiscussionComment(env, id).catch(() => {});
  return doomed.length;
}
