import type { OrionCloudEnv } from "./env.js";

const SESSION_COOKIE_NAME = "orion_session";
const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60; // 7 dias
const encoder = new TextEncoder();

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function fromBase64Url(input: string): Uint8Array {
  const padded = input.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((input.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function timingSafeEqualStr(a: string, b: string): boolean {
  const len = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let i = 0; i < len; i += 1) {
    diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  }
  return diff === 0;
}

async function hmacSha256(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, encoder.encode(message));
  return toBase64Url(new Uint8Array(sig));
}

function getSecret(env: OrionCloudEnv): string {
  const configured = env.ORION_SESSION_SECRET?.trim();
  if (configured && configured !== "CHANGE_ME" && configured.length >= 16) {
    return configured;
  }
  const pass = env.ORION_AUTH_PASSWORD?.trim() || "orion-default-ephemeral-key";
  return `aksurim-orion-cloud:${pass}`;
}

export function getAuthUsername(env: OrionCloudEnv): string {
  return env.ORION_AUTH_USER?.trim() || "lucena";
}

export function isAuthEnabled(env: OrionCloudEnv): boolean {
  const password = env.ORION_AUTH_PASSWORD?.trim();
  return Boolean(password && password !== "CHANGE_ME");
}

export async function verifyCredentials(
  env: OrionCloudEnv,
  username: string,
  password: string,
): Promise<boolean> {
  if (!isAuthEnabled(env)) {
    return true;
  }
  const expectedUser = getAuthUsername(env);
  const expectedPass = env.ORION_AUTH_PASSWORD?.trim() ?? "";
  if (!expectedPass) return false;

  const userOk = timingSafeEqualStr(
    username.trim().toLowerCase(),
    expectedUser.toLowerCase(),
  );
  const passHashA = await hmacSha256(`orion-pw:${expectedUser}`, password);
  const passHashB = await hmacSha256(`orion-pw:${expectedUser}`, expectedPass);
  return userOk && timingSafeEqualStr(passHashA, passHashB);
}

export async function createSessionToken(
  env: OrionCloudEnv,
  username: string,
): Promise<string> {
  const exp = Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS;
  const payloadB64 = toBase64Url(encoder.encode(JSON.stringify({ u: username, exp })));
  const sig = await hmacSha256(getSecret(env), payloadB64);
  return `${payloadB64}.${sig}`;
}

export async function getAuthenticatedUser(
  req: Request,
  env: OrionCloudEnv,
): Promise<string | null> {
  if (!isAuthEnabled(env)) {
    return getAuthUsername(env);
  }
  const cookieHeader = req.headers.get("cookie") || "";
  let token = "";
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    if (k === SESSION_COOKIE_NAME) {
      token = decodeURIComponent(part.slice(idx + 1).trim());
      break;
    }
  }
  if (!token) return null;

  const dotIdx = token.indexOf(".");
  if (dotIdx <= 0) return null;
  const payloadB64 = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);
  const expectedSig = await hmacSha256(getSecret(env), payloadB64);
  if (!timingSafeEqualStr(sig, expectedSig)) {
    return null;
  }

  try {
    const json = new TextDecoder().decode(fromBase64Url(payloadB64));
    const parsed = JSON.parse(json) as { u?: string; exp?: number };
    if (
      typeof parsed.u !== "string" ||
      typeof parsed.exp !== "number" ||
      parsed.exp < Math.floor(Date.now() / 1000)
    ) {
      return null;
    }
    return parsed.u;
  } catch {
    return null;
  }
}

export async function buildSetSessionCookie(
  env: OrionCloudEnv,
  username: string,
  isHttps: boolean,
): Promise<string> {
  const token = await createSessionToken(env, username);
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${SESSION_TTL_SECONDS}`,
  ];
  if (isHttps) parts.push("Secure");
  return parts.join("; ");
}

export function buildClearSessionCookie(isHttps: boolean): string {
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    "Max-Age=0",
  ];
  if (isHttps) parts.push("Secure");
  return parts.join("; ");
}
