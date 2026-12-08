// GET /status: which permissions the forum's GitHub App asks for, and which its
// installation on the forum repo has actually accepted. No secrets, just names.
import { GITHUB, UA, reply } from "../lib/common.js";
import { REPO, appJwt } from "../lib/app.js";

export async function onRequestGet({ env }) {
  if (!env.APP_ID || !env.APP_PRIVATE_KEY) return reply(503, { error: "The app's key isn't set up." });
  const headers = { ...UA, Authorization: `Bearer ${await appJwt(env)}` };
  const [app, installation] = await Promise.all([
    fetch(`${GITHUB}/app`, { headers }).then((r) => r.json()),
    fetch(`${GITHUB}/repos/${REPO}/installation`, { headers }).then((r) => r.json()),
  ]);
  const requested = app.permissions || {};
  const granted = installation.permissions || {};
  const missing = Object.entries(requested).filter(([name, level]) => granted[name] !== level).map(([name, level]) => `${name}:${level}`);
  return reply(200, { requested, granted, missing, suspended: Boolean(installation.suspended_at) });
}
