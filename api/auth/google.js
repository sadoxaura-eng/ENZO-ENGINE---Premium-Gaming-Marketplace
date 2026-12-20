import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { getDb, ensureSchema } from "../../lib/db.js";
import { customerSessionCookie, customerTokenHash } from "../../lib/customer-auth.js";

const STATE_COOKIE = "enzo_google_state";
function getRedirectUri(req) {
  if (process.env.GOOGLE_REDIRECT_URI) return process.env.GOOGLE_REDIRECT_URI;
  const forwardedHost = String(req.headers["x-forwarded-host"] || "").split(",")[0].trim();
  const forwardedProto = String(req.headers["x-forwarded-proto"] || "https").split(",")[0].trim();
  if (forwardedHost.endsWith(".pages.dev")) {
    return forwardedProto + "://" + forwardedHost + "/api/auth/google";
  }
  return "https://enzo-engine.vercel.app/api/auth/google";
}

function stateSecret() {
  return process.env.ENZO_ENGINE_SESSION_SECRET || process.env.ENZO_ENGINE_ADMIN_KEY || "";
}
function signState(value) {
  return createHmac("sha256", stateSecret()).update(value).digest("hex");
}
function validState(req, state) {
  const raw = typeof req.headers.cookie === "string" ? req.headers.cookie : "";
  const part = raw.split(";").map(x => x.trim()).find(x => x.startsWith(STATE_COOKIE + "="));
  const stored = part ? part.slice(STATE_COOKIE.length + 1) : "";
  const [saved, signature] = stored.split(".");
  if (!saved || !signature || saved !== state || !stateSecret()) return false;
  const expected = Buffer.from(signState(saved));
  const supplied = Buffer.from(signature);
  return expected.length === supplied.length && timingSafeEqual(expected, supplied);
}
function clearStateCookie() {
  return STATE_COOKIE + "=; HttpOnly; Secure; SameSite=Lax; Path=/api/auth/google; Max-Age=0";
}
function redirect(res, status) {
  res.setHeader("Set-Cookie", clearStateCookie());
  return res.redirect(302, "/?auth=" + encodeURIComponent(status));
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store, max-age=0");
  res.setHeader("Referrer-Policy", "no-referrer");
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed" });
  }

  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  if (!clientId || !clientSecret || !stateSecret()) return redirect(res, "google_not_configured");

  const code = typeof req.query?.code === "string" ? req.query.code : "";
  const state = typeof req.query?.state === "string" ? req.query.state : "";
  if (!code) {
    if (req.query?.error) return redirect(res, "google_cancelled");
    const nonce = randomBytes(24).toString("hex");
    res.setHeader("Set-Cookie", STATE_COOKIE + "=" + nonce + "." + signState(nonce) + "; HttpOnly; Secure; SameSite=Lax; Path=/api/auth/google; Max-Age=600");
    const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    url.search = new URLSearchParams({
      client_id: clientId,
      redirect_uri: getRedirectUri(req),
      response_type: "code",
      scope: "openid email profile",
      state: nonce,
      prompt: "select_account"
    }).toString();
    return res.redirect(302, url.toString());
  }

  if (!state || !validState(req, state)) return redirect(res, "google_state_error");
  try {
    const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
      body: new URLSearchParams({
        code, client_id: clientId, client_secret: clientSecret,
        redirect_uri: getRedirectUri(req), grant_type: "authorization_code"
      }).toString()
    });
    const tokenData = await tokenResponse.json().catch(() => ({}));
    if (!tokenResponse.ok || typeof tokenData.access_token !== "string") return redirect(res, "google_failed");

    const profileResponse = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
      headers: { Authorization: "Bearer " + tokenData.access_token, Accept: "application/json" }
    });
    const profile = await profileResponse.json().catch(() => ({}));
    if (!profileResponse.ok || typeof profile.sub !== "string" ||
        typeof profile.email !== "string" || !(profile.email_verified === true || profile.email_verified === "true")) {
      return redirect(res, "google_email_unverified");
    }

    const sql = getDb();
    await ensureSchema(sql);
    const users = await sql`
      INSERT INTO customer_users (google_sub,email,display_name,picture_url,last_login_at)
      VALUES (${profile.sub},${profile.email.toLowerCase()},${String(profile.name || "").slice(0,160)},${typeof profile.picture === "string" ? profile.picture.slice(0,1000) : null},NOW())
      ON CONFLICT (email) DO UPDATE SET
        google_sub=EXCLUDED.google_sub,
        display_name=EXCLUDED.display_name,
        picture_url=EXCLUDED.picture_url,
        last_login_at=NOW()
      RETURNING id
    `;
    const token = randomBytes(32).toString("hex");
    const tokenHash = customerTokenHash(token);
    await sql`DELETE FROM customer_sessions WHERE expires_at<NOW()`;
    await sql`INSERT INTO customer_sessions(token_hash,user_id,expires_at) VALUES(${tokenHash},${users[0].id},NOW()+INTERVAL '30 days')`;
    res.setHeader("Set-Cookie", [
      clearStateCookie(),
      customerSessionCookie(token)
    ]);
    return res.redirect(302, "/?auth=success");
  } catch (error) {
    console.error("Google sign-in failed:", error?.message || error);
    return redirect(res, "google_failed");
  }
}
