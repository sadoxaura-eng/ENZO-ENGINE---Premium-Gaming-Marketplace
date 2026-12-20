import { timingSafeEqual } from "node:crypto";
import { getDb, ensureSchema } from "../../lib/db.js";

function authorized(req) {
  const configured = process.env.ENZO_ENGINE_ADMIN_KEY;
  const header = req.headers.authorization || "";
  const supplied = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!configured || !supplied) return false;
  const a = Buffer.from(configured);
  const b = Buffer.from(supplied);
  return a.length === b.length && timingSafeEqual(a, b);
}

function fail(res, status, error) {
  return res.status(status).json({ error });
}

export default async function handler(req, res) {
  if (!authorized(req)) return fail(res, 401, "Unauthorized");
  try {
    const sql = getDb();
    await ensureSchema(sql);

    if (req.method === "GET") {
      const rows = await sql`
        SELECT id, name, description, category, emoji, price_minor,
               currency, is_active, (file_key IS NOT NULL) AS file_ready
        FROM products ORDER BY created_at DESC
      `;
      return res.status(200).json({ products: rows });
    }

    if (req.method === "POST") {
      const { id, name, description = "", category = "Other", emoji = "🎮", priceMinor, currency = "MAD" } = req.body || {};
      if (typeof id !== "string" || !/^[a-zA-Z0-9_-]{2,80}$/.test(id) ||
          typeof name !== "string" || !name.trim() || name.length > 120 ||
          !Number.isSafeInteger(priceMinor) || priceMinor < 1000 ||
          !["MAD"].includes(currency) ||
          typeof description !== "string" || description.length > 2000 ||
          typeof category !== "string" || category.length > 60 ||
          typeof emoji !== "string" || emoji.length > 16) {
        return fail(res, 400, "Invalid product details. Price must be at least 10 MAD.");
      }
      await sql`
        INSERT INTO products (id, name, description, category, emoji, price_minor, currency, is_active)
        VALUES (${id}, ${name.trim()}, ${description}, ${category}, ${emoji}, ${priceMinor}, ${currency}, FALSE)
      `;
      return res.status(201).json({ ok: true, message: "Product saved as inactive until its private file is uploaded." });
    }

    if (req.method === "PATCH") {
      const { id, name, description = "", category = "Other", emoji = "🎮", priceMinor, isActive = false } = req.body || {};
      if (typeof id !== "string" || !Number.isSafeInteger(priceMinor) || priceMinor < 1000 ||
          typeof name !== "string" || !name.trim() || name.length > 120 ||
          typeof description !== "string" || description.length > 2000 ||
          typeof category !== "string" || category.length > 60 ||
          typeof emoji !== "string" || emoji.length > 16 || typeof isActive !== "boolean") {
        return fail(res, 400, "Invalid product update.");
      }
      const rows = await sql`
        UPDATE products SET name = ${name.trim()}, description = ${description},
          category = ${category}, emoji = ${emoji}, price_minor = ${priceMinor},
          is_active = (${isActive} AND file_key IS NOT NULL), updated_at = NOW()
        WHERE id = ${id} RETURNING id
      `;
      if (!rows.length) return fail(res, 404, "Product not found.");
      return res.status(200).json({ ok: true });
    }

    if (req.method === "DELETE") {
      const id = req.body?.id;
      if (typeof id !== "string") return fail(res, 400, "Product id is required.");
      const rows = await sql`
        UPDATE products SET is_active = FALSE, updated_at = NOW()
        WHERE id = ${id} RETURNING id
      `;
      if (!rows.length) return fail(res, 404, "Product not found.");
      return res.status(200).json({ ok: true, deactivated: true });
    }

    res.setHeader("Allow", "GET, POST, PATCH, DELETE");
    return fail(res, 405, "Method not allowed");
  } catch (error) {
    console.error("Admin products API failed:", error?.message || error);
    return fail(res, 500, "Admin product operation failed.");
  }
}
