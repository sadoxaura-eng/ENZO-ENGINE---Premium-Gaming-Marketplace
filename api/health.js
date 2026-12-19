import { getDb, ensureSchema } from "../lib/db.js";

export default async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed" });
  }
  try {
    const sql = getDb();
    await ensureSchema(sql);
    const rows = await sql`SELECT NOW() AS database_time`;
    return res.status(200).json({
      ok: true,
      database: "connected",
      time: rows[0].database_time
    });
  } catch (error) {
    console.error("Health check failed:", error?.message || error);
    return res.status(503).json({ ok: false, error: "Backend or database unavailable" });
  }
}
