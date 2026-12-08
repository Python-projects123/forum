// POST /admin/ban    { type: "login" | "ip", value, reason }  -> add a ban
// DELETE /admin/ban  { type, value }                          -> lift a ban
import { cors, reply, requireAdmin } from "../../lib/common.js";
import { rebuildBanIndex, sweepBoards } from "../../lib/app.js";

const IP_PATTERN = /^(\d{1,3}\.){3}\d{1,3}$|^[0-9a-f:]+$/i;
const LOGIN_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,38})$/i;

async function readBan(request) {
  const body = await request.json().catch(() => ({}));
  const type = body.type;
  const value = String(body.value || "").trim();
  if (type === "ip" && IP_PATTERN.test(value)) return { type, value, reason: String(body.reason || "").slice(0, 200) };
  if (type === "login" && LOGIN_PATTERN.test(value)) return { type, value: value.toLowerCase(), reason: String(body.reason || "").slice(0, 200) };
  return null;
}

export function onRequestOptions() {
  return new Response(null, { status: 204, headers: cors });
}

export async function onRequestPost({ request, env }) {
  const { user, error } = await requireAdmin(request, env);
  if (error) return error;
  const ban = await readBan(request);
  if (!ban) return reply(400, { error: "Give a valid GitHub username or IP address." });
  if (ban.type === "login" && ban.value === env.ADMIN_LOGIN.toLowerCase()) return reply(400, { error: "You can't ban yourself." });
  await env.FORUM_KV.put(`ban:${ban.type}:${ban.value}`, JSON.stringify({
    reason: ban.reason,
    at: new Date().toISOString(),
    by: user.login,
  }));
  // Remove what they've already posted. Their new comments are removed when a board is opened.
  await rebuildBanIndex(env, ban);
  let removed = null;
  let sweepError;
  try {
    removed = await sweepBoards(env);
  } catch (error) {
    sweepError = error.message;
  }
  return reply(200, { ok: true, removed, sweepError });
}

export async function onRequestDelete({ request, env }) {
  const { error } = await requireAdmin(request, env);
  if (error) return error;
  const ban = await readBan(request);
  if (!ban) return reply(400, { error: "Give a valid GitHub username or IP address." });
  await env.FORUM_KV.delete(`ban:${ban.type}:${ban.value}`);
  await rebuildBanIndex(env, { ...ban, lifted: true });
  return reply(200, { ok: true });
}
