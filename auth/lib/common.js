// Shared helpers for the forum's Cloudflare functions.
// KV keys:  user:<login>  -> account record with the IPs it was seen from
//           ban:login:<login>, ban:ip:<ip>  -> ban records

export const SITE_ORIGIN = "https://python-projects123.github.io";
export const GITHUB = "https://api.github.com";
export const UA = { "User-Agent": "forum-auth", Accept: "application/vnd.github+json" };
const MAX_IPS_PER_USER = 25;

export const cors = {
  "Access-Control-Allow-Origin": SITE_ORIGIN,
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type",
  "Access-Control-Max-Age": "86400",
};

export function reply(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

export function clientIp(request) {
  return request.headers.get("CF-Connecting-IP") || "unknown";
}

// Who owns this GitHub token? Returns the GitHub user, or null if the token is bad.
export async function githubUser(token) {
  if (!token) return null;
  const response = await fetch(`${GITHUB}/user`, { headers: { ...UA, Authorization: `Bearer ${token}` } });
  return response.ok ? response.json() : null;
}

export function bearer(request) {
  return (request.headers.get("Authorization") || "").replace(/^bearer\s+/i, "");
}

export async function banFor(env, login, ip) {
  const [byLogin, byIp] = await Promise.all([
    login ? env.FORUM_KV.get(`ban:login:${login.toLowerCase()}`, "json") : null,
    ip ? env.FORUM_KV.get(`ban:ip:${ip}`, "json") : null,
  ]);
  return byLogin || byIp || null;
}

// Remember that this account was seen from this IP (sign-in or upload).
export async function recordVisit(env, user, request, action) {
  const key = `user:${user.login.toLowerCase()}`;
  const now = new Date().toISOString();
  const ip = clientIp(request);
  const country = request.headers.get("CF-IPCountry") || "";
  const record = (await env.FORUM_KV.get(key, "json")) || {
    login: user.login,
    id: user.id,
    avatar: user.avatar_url,
    firstSeen: now,
    ips: [],
  };
  record.login = user.login;
  record.avatar = user.avatar_url;
  record.lastSeen = now;
  record.lastAction = action;
  const seen = record.ips.find((entry) => entry.ip === ip);
  if (seen) {
    seen.lastSeen = now;
    seen.count = (seen.count || 1) + 1;
  } else {
    record.ips.unshift({ ip, country, firstSeen: now, lastSeen: now, count: 1 });
    record.ips = record.ips.slice(0, MAX_IPS_PER_USER);
  }
  await env.FORUM_KV.put(key, JSON.stringify(record));
}

// Admin requests: the caller must be signed in as the forum owner.
export async function requireAdmin(request, env) {
  if (request.headers.get("Origin") !== SITE_ORIGIN) return { error: reply(403, { error: "Admin requests only work from the forum." }) };
  const user = await githubUser(bearer(request));
  if (!user) return { error: reply(401, { error: "Your sign-in expired. Sign in again." }) };
  if (user.login.toLowerCase() !== env.ADMIN_LOGIN.toLowerCase()) return { error: reply(403, { error: "Only the forum owner can do this." }) };
  return { user };
}
