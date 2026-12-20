import { createHmac, timingSafeEqual } from "node:crypto";

const COOKIE = "enzo_admin_session";
const MAX_AGE = 30 * 24 * 60 * 60;

function secret() {
  return process.env.ENZO_ENGINE_ADMIN_KEY || "";
}
function sign(value) {
  return createHmac("sha256", secret()).update(value).digest("hex");
}
export function createAdminCookie() {
  const expires = Math.floor(Date.now() / 1000) + MAX_AGE;
  const payload = String(expires);
  const token = payload + "." + sign(payload);
  return COOKIE + "=" + token + "; HttpOnly; Secure; SameSite=Strict; Path=/api/admin; Max-Age=" + MAX_AGE;
}
export function clearAdminCookie() {
  return COOKIE + "=; HttpOnly; Secure; SameSite=Strict; Path=/api/admin; Max-Age=0";
}
export function isAdminRequest(req) {
  const key = secret();
  if (!key) return false;
  const raw = req.headers.cookie || "";
  const part = raw.split(";").map(x => x.trim()).find(x => x.startsWith(COOKIE + "="));
  if (!part) return false;
  const token = part.slice(COOKIE.length + 1);
  const [payload, signature] = token.split(".");
  if (!payload || !signature || !/^\d+$/.test(payload)) return false;
  if (Number(payload) < Math.floor(Date.now() / 1000)) return false;
  const expected = Buffer.from(sign(payload));
  const supplied = Buffer.from(signature);
  return expected.length === supplied.length && timingSafeEqual(expected, supplied);
}
export function verifyAdminPassword(value) {
  const key = secret();
  if (!key || typeof value !== "string") return false;
  const a = Buffer.from(key);
  const b = Buffer.from(value);
  return a.length === b.length && timingSafeEqual(a, b);
}
