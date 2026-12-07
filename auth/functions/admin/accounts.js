// GET /admin/accounts: every account seen by the helper, with IPs, plus all bans.
import { cors, reply, requireAdmin } from "../../lib/common.js";

async function listAll(env, prefix) {
  const keys = [];
  let cursor;
  do {
    const page = await env.FORUM_KV.list({ prefix, cursor });
    keys.push(...page.keys.map((k) => k.name));
    cursor = page.list_complete ? null : page.cursor;
  } while (cursor);
  return Promise.all(keys.map(async (name) => ({ key: name, value: await env.FORUM_KV.get(name, "json") })));
}

export function onRequestOptions() {
  return new Response(null, { status: 204, headers: cors });
}

export async function onRequestGet({ request, env }) {
  const { error } = await requireAdmin(request, env);
  if (error) return error;
  const [users, bans] = await Promise.all([listAll(env, "user:"), listAll(env, "ban:")]);
  return reply(200, {
    accounts: users.map((u) => u.value).filter(Boolean),
    bans: bans.filter((b) => b.value).map((b) => {
      const [, type, ...rest] = b.key.split(":");
      return { type, value: rest.join(":"), ...b.value };
    }),
  });
}
