import { getDb, ensureSchema } from "../../lib/db.js";
import { isAdminRequest } from "../../lib/admin-auth.js";

function fail(res, status, error) { return res.status(status).json({ error }); }
function validUrl(value) {
  if (typeof value !== "string" || !value.trim()) return false;
  try { const u = new URL(value); return u.protocol === "https:"; } catch { return false; }
}

export default async function handler(req, res) {
  if (!isAdminRequest(req)) return fail(res, 401, "Unauthorized");
  try {
    const sql = getDb();
    await ensureSchema(sql);

    if (req.method === "GET") {
      const rows = await sql`
        SELECT id, product_code, name, description, category, emoji, price_minor,
               currency, delivery_type, delivery_url, is_active, is_maintenance,
               (file_key IS NOT NULL) AS file_ready
        FROM products ORDER BY created_at DESC
      `;
      return res.status(200).json({ products: rows });
    }

    if (req.method === "POST") {
      const b = req.body || {};
      const { id, name, description = "", category = "Other", emoji = "🎮",
        priceMinor, currency = "MAD", productCode, deliveryType = "apk",
        deliveryUrl = "", isMaintenance = false } = b;
      const types = ["apk", "update", "link", "key"];
      if (typeof id !== "string" || !/^[a-zA-Z0-9_-]{2,80}$/.test(id) ||
          typeof name !== "string" || !name.trim() || name.length > 120 ||
          !Number.isSafeInteger(priceMinor) || priceMinor < 0 ||
          currency !== "MAD" ||
          typeof description !== "string" || description.length > 2000 ||
          typeof category !== "string" || category.length > 60 ||
          typeof emoji !== "string" || emoji.length > 16 ||
          typeof productCode !== "string" || !/^[A-Za-z0-9_-]{2,40}$/.test(productCode) ||
          !types.includes(deliveryType) || typeof isMaintenance !== "boolean" ||
          (deliveryType !== "key" && !validUrl(deliveryUrl)) ||
          (deliveryType === "key" && priceMinor < 1000)) {
        return fail(res, 400, "Check product code, type, URL and price. Paid keys require at least 10 MAD.");
      }
      const isDirect = deliveryType !== "key";
      await sql`
        INSERT INTO products
          (id, product_code, name, description, category, emoji, price_minor, currency,
           delivery_type, delivery_url, is_active, is_maintenance)
        VALUES
          (${id}, ${productCode}, ${name.trim()}, ${description}, ${category}, ${emoji},
           ${priceMinor}, ${currency}, ${deliveryType}, ${isDirect ? deliveryUrl.trim() : null},
           ${isDirect && !isMaintenance}, ${isMaintenance})
      `;
      return res.status(201).json({ ok: true, message: isDirect
        ? "Product saved. It appears in the store unless maintenance is enabled."
        : "Key product saved inactive until secure key inventory is configured." });
    }

    if (req.method === "PATCH") {
      const { id, isMaintenance } = req.body || {};
      if (typeof id !== "string" || typeof isMaintenance !== "boolean")
        return fail(res, 400, "Product id and maintenance status are required.");
      const rows = await sql`
        UPDATE products SET is_maintenance = ${isMaintenance},
          is_active = CASE WHEN ${isMaintenance} THEN FALSE
            WHEN delivery_type IN ('apk','update','link') AND delivery_url IS NOT NULL THEN TRUE
            ELSE is_active END,
          updated_at = NOW()
        WHERE id = ${id} RETURNING id
      `;
      if (!rows.length) return fail(res, 404, "Product not found.");
      return res.status(200).json({ ok: true });
    }

    if (req.method === "DELETE") {
      const id = req.body?.id;
      if (typeof id !== "string") return fail(res, 400, "Product id is required.");
      const rows = await sql`UPDATE products SET is_active = FALSE, updated_at = NOW() WHERE id = ${id} RETURNING id`;
      if (!rows.length) return fail(res, 404, "Product not found.");
      return res.status(200).json({ ok: true, deactivated: true });
    }
    res.setHeader("Allow", "GET, POST, PATCH, DELETE");
    return fail(res, 405, "Method not allowed");
  } catch (error) {
    if (error?.code === "23505") return fail(res, 409, "This product code or ID already exists.");
    console.error("Admin products API failed:", error?.message || error);
    return fail(res, 500, "Admin product operation failed.");
  }
}
