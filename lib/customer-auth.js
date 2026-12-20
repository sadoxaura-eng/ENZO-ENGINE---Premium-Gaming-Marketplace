import { createHash } from "node:crypto";

const COOKIE = "enzo_customer_session";
const MAX_AGE = 30 * 24 * 60 * 60;

export function getCustomerToken(req) {
  const raw = typeof req.headers.cookie === "string" ? req.headers.cookie : "";
  const item = raw.split(";").map(part => part.trim()).find(part => part.startsWith(COOKIE + "="));
  const token = item ? item.slice(COOKIE.length + 1) : "";
  return /^[a-f0-9]{64}$/i.test(token) ? token : "";
}

export function customerSessionCookie(token) {
  return COOKIE + "=" + token + "; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=" + MAX_AGE;
}

export function clearCustomerSessionCookie() {
  return COOKIE + "=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0";
}

export async function getCustomerFromRequest(req, sql) {
  const token = getCustomerToken(req);
  if (!token) return null;
  const tokenHash = createHash("sha256").update(token).digest("hex");
  const rows = await sql`
    SELECT u.id,u.email,u.display_name,u.picture_url
    FROM customer_sessions s
    JOIN customer_users u ON u.id=s.user_id
    WHERE s.token_hash=${tokenHash} AND s.expires_at>NOW()
    LIMIT 1
  `;
  return rows[0] || null;
}

export function customerTokenHash(token) {
  return createHash("sha256").update(token).digest("hex");
}
