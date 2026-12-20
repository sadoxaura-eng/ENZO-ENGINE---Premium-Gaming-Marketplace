import { createHash } from "node:crypto";
import { getDb } from "../../lib/db.js";
import { createAdminCookie, clearAdminCookie, verifyAdminPassword, isAdminRequest } from "../../lib/admin-auth.js";

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store, max-age=0");
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (req.method === "GET") {
    return res.status(isAdminRequest(req) ? 200 : 401).json({ authenticated: isAdminRequest(req) });
  }
  if (req.method === "DELETE") {
    res.setHeader("Set-Cookie", clearAdminCookie());
    return res.status(200).json({ ok: true });
  }
  if (req.method !== "POST") {
    res.setHeader("Allow", "GET, POST, DELETE");
    return res.status(405).json({ error: "Method not allowed" });
  }
  try {
    const sql = getDb();
    await sql`CREATE TABLE IF NOT EXISTS admin_login_limits (
      ip_hash TEXT PRIMARY KEY,
      attempts INTEGER NOT NULL DEFAULT 0,
      window_started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      blocked_until TIMESTAMPTZ
    )`;
    /* Trust Vercel's single-hop client IP header; do not trust user-controlled X-Forwarded-For. */
    const forwarded = req.headers["x-real-ip"] || req.socket?.remoteAddress || "unknown";
    const clientIp = String(forwarded).trim().slice(0, 100) || "unknown";
    const ipHash = createHash("sha256").update(clientIp).digest("hex");
    const current = await sql`SELECT blocked_until FROM admin_login_limits WHERE ip_hash=${ipHash} LIMIT 1`;
    if (current[0]?.blocked_until && new Date(current[0].blocked_until).getTime() > Date.now()) {
      return res.status(429).json({ error: "Too many login attempts. Try again in 15 minutes." });
    }
    if (typeof req.body?.password !== "string" || req.body.password.length > 256 || !verifyAdminPassword(req.body.password)) {
      const result = await sql`
        INSERT INTO admin_login_limits (ip_hash, attempts, window_started_at, blocked_until)
        VALUES (${ipHash}, 1, NOW(), NULL)
        ON CONFLICT (ip_hash) DO UPDATE SET
          attempts = CASE WHEN admin_login_limits.window_started_at < NOW() - INTERVAL '15 minutes' THEN 1 ELSE admin_login_limits.attempts + 1 END,
          window_started_at = CASE WHEN admin_login_limits.window_started_at < NOW() - INTERVAL '15 minutes' THEN NOW() ELSE admin_login_limits.window_started_at END,
          blocked_until = CASE WHEN (CASE WHEN admin_login_limits.window_started_at < NOW() - INTERVAL '15 minutes' THEN 1 ELSE admin_login_limits.attempts + 1 END) >= 8 THEN NOW() + INTERVAL '15 minutes' ELSE NULL END
        RETURNING attempts
      `;
      const attempts = Number(result[0]?.attempts || 1);
      return res.status(attempts >= 8 ? 429 : 401).json({ error: attempts >= 8 ? "Too many login attempts. Try again in 15 minutes." : "Incorrect admin password" });
    }
    await sql`DELETE FROM admin_login_limits WHERE ip_hash=${ipHash}`;
  } catch (error) {
    console.error("Admin login protection failed:", error?.message || error);
    return res.status(503).json({ error: "Admin login is temporarily unavailable" });
  }
  res.setHeader("Set-Cookie", createAdminCookie());
  return res.status(200).json({ ok: true, authenticated: true });
}
