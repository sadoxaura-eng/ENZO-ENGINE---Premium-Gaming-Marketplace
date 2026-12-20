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
      SELECT id, product_code, name, description, category, emoji,
             price_minor, currency, delivery_type, delivery_url, image_url, key_duration_prices
      FROM products
      WHERE is_active = TRUE AND is_maintenance = FALSE
        AND ((delivery_type IN ('apk','update','link') AND delivery_url IS NOT NULL)
          OR (delivery_type = 'key' AND EXISTS (SELECT 1 FROM key_inventory ki WHERE ki.product_id=products.id AND ki.status='available')))
      ORDER BY created_at DESC
    `;
    return res.status(200).json({ products: rows.map(p => ({
      id: p.id, productCode: p.product_code, name: p.name,
      description: p.description, category: p.category, emoji: p.emoji,
      price: Number(p.price_minor) / 100, currency: p.currency,
      deliveryType: p.delivery_type, deliveryUrl: p.delivery_url, imageUrl: p.image_url,
      keyDurationPrices: p.delivery_type === "key" ? p.key_duration_prices : {}
    })) });
  } catch (error) {
    console.error("Products endpoint failed:", error?.message || error);
    return res.status(503).json({ error: "Products are temporarily unavailable" });
  }
}
