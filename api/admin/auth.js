import { createAdminCookie, clearAdminCookie, verifyAdminPassword, isAdminRequest } from "../../lib/admin-auth.js";

export default async function handler(req, res) {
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
  if (!verifyAdminPassword(req.body?.password)) {
    return res.status(401).json({ error: "Incorrect admin password" });
  }
  res.setHeader("Set-Cookie", createAdminCookie());
  return res.status(200).json({ ok: true, authenticated: true });
}
