import { getDb, ensureSchema } from "../lib/db.js";

export default async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed" });
  }
  try {
    const sql = getDb();
    await ensureSchema(sql);
    const rows = await sql`
      SELECT id, name, description, category, emoji,
             price_minor, currency
      FROM products
      WHERE is_active = TRUE AND file_key IS NOT NULL
      ORDER BY created_at DESC
    `;
    return res.status(200).json({
      products: rows.map(p => ({
        id: p.id,
        name: p.name,
        description: p.description,
        category: p.category,
        emoji: p.emoji,
        price: Number(p.price_minor) / 100,
        currency: p.currency
      }))
    });
  } catch (error) {
    console.error("Products endpoint failed:", error?.message || error);
    return res.status(503).json({ error: "Products are temporarily unavailable" });
  }
}
