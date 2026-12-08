// Image uploads for the forum. A signed-in visitor sends an image; this checks who
// they are and that the file really is an image, then saves it into the forum repo
// using the GitHub App's own access (visitors can't write to the repo themselves).

import { banFor, clientIp, recordVisit } from "../lib/common.js";

const SITE_ORIGIN = "https://python-projects123.github.io";
const REPO = "Python-projects123/forum";
const MAX_BYTES = 25 * 1024 * 1024; // about the most a free Cloudflare function can safely hold and encode
const GITHUB = "https://api.github.com";
const UA = { "User-Agent": "forum-auth", Accept: "application/vnd.github+json" };

const cors = {
  "Access-Control-Allow-Origin": SITE_ORIGIN,
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type",
  "Access-Control-Max-Age": "86400",
};

function reply(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });
}

// Only real image formats, recognised by their first bytes. SVG is refused
// because it can carry scripts.
function imageType(bytes) {
  const starts = (...sig) => sig.every((b, i) => bytes[i] === b);
  if (starts(0x89, 0x50, 0x4e, 0x47)) return "png";
  if (starts(0xff, 0xd8, 0xff)) return "jpg";
  if (starts(0x47, 0x49, 0x46, 0x38)) return "gif";
  if (starts(0x52, 0x49, 0x46, 0x46) && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) return "webp";
  return null;
}

function base64(bytes) {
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
async function appJwt(env) {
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

async function installationToken(env) {
  const jwt = await appJwt(env);
  const headers = { ...UA, Authorization: `Bearer ${jwt}` };
  const installation = await fetch(`${GITHUB}/repos/${REPO}/installation`, { headers });
  if (!installation.ok) throw new Error("The forum's GitHub App isn't installed on the repository");
  const { id } = await installation.json();
  const tokenResponse = await fetch(`${GITHUB}/app/installations/${id}/access_tokens`, { method: "POST", headers });
  if (!tokenResponse.ok) throw new Error("GitHub refused the app's access");
  const { token, permissions } = await tokenResponse.json();
  return { token, permissions };
}

export function onRequestOptions() {
  return new Response(null, { status: 204, headers: cors });
}

export async function onRequestPost({ request, env }) {
  if (request.headers.get("Origin") !== SITE_ORIGIN) return reply(403, { error: "Uploads only work from the forum." });
  if (!env.APP_ID || !env.APP_PRIVATE_KEY) return reply(503, { error: "Image uploads aren't set up yet." });

  // Who is uploading? The token is the one from "Sign in to edit your comments".
  const userToken = (request.headers.get("Authorization") || "").replace(/^bearer\s+/i, "");
  if (!userToken) return reply(401, { error: "Sign in to upload images." });
  const userResponse = await fetch(`${GITHUB}/user`, { headers: { ...UA, Authorization: `Bearer ${userToken}` } });
  if (!userResponse.ok) return reply(401, { error: "Your sign-in expired. Sign in again to upload images." });
  const user = await userResponse.json();
  const { login } = user;
  if (await banFor(env, login, clientIp(request))) return reply(403, { error: "This account can't upload images." });

  const length = Number(request.headers.get("Content-Length") || 0);
  if (length > MAX_BYTES) return reply(413, { error: "Images can be up to 25 MB." });
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.length === 0) return reply(400, { error: "That file is empty." });
  if (bytes.length > MAX_BYTES) return reply(413, { error: "Images can be up to 25 MB." });
  const ext = imageType(bytes);
  if (!ext) return reply(415, { error: "Only PNG, JPEG, GIF and WebP images can be uploaded." });

  try {
    const { token, permissions } = await installationToken(env);
    const now = new Date();
    const month = `${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
    const path = `uploads/${month}/${login.toLowerCase()}-${crypto.randomUUID()}.${ext}`;
    const save = await fetch(`${GITHUB}/repos/${REPO}/contents/${path}`, {
      method: "PUT",
      headers: { ...UA, Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ message: `Upload image from ${login}`, content: base64(bytes) }),
    });
    if (!save.ok) {
      const detail = (await save.json().catch(() => ({}))).message || "";
      const access = permissions?.contents === "write" ? "" : ". The forum's GitHub App needs Contents: Read and write, accepted on its installation";
      throw new Error(`GitHub didn't save the image (${save.status}${detail ? `: ${detail}` : ""})${access}`);
    }
    await recordVisit(env, user, request, "upload");
    return reply(200, { url: `https://raw.githubusercontent.com/${REPO}/main/${path}` });
  } catch (error) {
    return reply(502, { error: error.message });
  }
}
