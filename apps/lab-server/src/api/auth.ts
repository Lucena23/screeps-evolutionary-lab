import crypto from "node:crypto";
import type http from "node:http";

const SESSION_COOKIE_NAME = "orion_session";
const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60; // 7 dias

let ephemeralSecret: string | null = null;

function getSessionSecret(): string {
  const configured = process.env.ORION_SESSION_SECRET?.trim();
  if (configured && configured !== "CHANGE_ME" && configured.length >= 16) {
    return configured;
  }
  const password = process.env.ORION_AUTH_PASSWORD?.trim();
  if (password && password !== "CHANGE_ME") {
    return crypto
      .createHash("sha256")
      .update(`aksurim-orion-session:${password}`)
      .digest("hex");
  }
  if (!ephemeralSecret) {
    ephemeralSecret = crypto.randomBytes(32).toString("hex");
  }
  return ephemeralSecret;
}

export function getAuthUsername(): string {
  return process.env.ORION_AUTH_USER?.trim() || "lucena";
}

export function isAuthEnabled(): boolean {
  const password = process.env.ORION_AUTH_PASSWORD?.trim();
  return Boolean(password && password !== "CHANGE_ME");
}

function safeCompare(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) {
    // Executa comparação dummy para evitar timing leak de tamanho
    crypto.timingSafeEqual(bufA, bufA);
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

export function verifyCredentials(username: string, password: string): boolean {
  if (!isAuthEnabled()) {
    return true;
  }
  const expectedUser = getAuthUsername();
  const expectedPass = process.env.ORION_AUTH_PASSWORD?.trim() ?? "";
  if (!expectedPass) {
    return false;
  }

  // Deriva ambos com scrypt + salt fixo por instância para resistência a timing/brute-force
  const salt = `orion-auth:${expectedUser}`;
  const providedHash = crypto.scryptSync(password, salt, 32).toString("hex");
  const expectedHash = crypto.scryptSync(expectedPass, salt, 32).toString("hex");

  const userOk = safeCompare(username.trim().toLowerCase(), expectedUser.toLowerCase());
  const passOk = safeCompare(providedHash, expectedHash);
  return userOk && passOk;
}

function signPayload(payloadB64: string): string {
  return crypto
    .createHmac("sha256", getSessionSecret())
    .update(payloadB64)
    .digest("base64url");
}

export function createSessionToken(username: string): string {
  const exp = Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS;
  const payload = JSON.stringify({ u: username, exp });
  const payloadB64 = Buffer.from(payload, "utf8").toString("base64url");
  const sig = signPayload(payloadB64);
  return `${payloadB64}.${sig}`;
}

export function verifySessionToken(token: string): string | null {
  const dotIdx = token.indexOf(".");
  if (dotIdx <= 0) {
    return null;
  }
  const payloadB64 = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);
  const expectedSig = signPayload(payloadB64);
  if (!safeCompare(sig, expectedSig)) {
    return null;
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(payloadB64, "base64url").toString("utf8"),
    ) as { u?: string; exp?: number };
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

function parseCookies(header: string | undefined): Record<string, string> {
  const cookies: Record<string, string> = {};
  if (!header) {
    return cookies;
  }
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    cookies[key] = decodeURIComponent(val);
  }
  return cookies;
}

export function getAuthenticatedUser(req: http.IncomingMessage): string | null {
  if (!isAuthEnabled()) {
    return getAuthUsername();
  }
  const cookies = parseCookies(req.headers.cookie);
  const token = cookies[SESSION_COOKIE_NAME];
  if (!token) {
    return null;
  }
  return verifySessionToken(token);
}

export function isRequestHttps(req: http.IncomingMessage): boolean {
  const proto = req.headers["x-forwarded-proto"];
  if (typeof proto === "string" && proto.toLowerCase().includes("https")) {
    return true;
  }
  return process.env.NODE_ENV === "production";
}

export function buildSetSessionCookie(
  username: string,
  secure: boolean,
): string {
  const token = createSessionToken(username);
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${SESSION_TTL_SECONDS}`,
  ];
  if (secure) {
    parts.push("Secure");
  }
  return parts.join("; ");
}

export function buildClearSessionCookie(secure: boolean): string {
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    "Max-Age=0",
  ];
  if (secure) {
    parts.push("Secure");
  }
  return parts.join("; ");
}
