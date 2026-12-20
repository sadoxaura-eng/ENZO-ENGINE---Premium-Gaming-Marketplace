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
               currency, delivery_type, delivery_url, image_url, is_active, is_maintenance,
               (file_key IS NOT NULL) AS file_ready, validity_days, key_duration_prices,
               (SELECT COUNT(*)::int FROM key_inventory ki WHERE ki.product_id=products.id AND ki.status='available') AS keys_available,
               (SELECT COUNT(*)::int FROM key_inventory ki WHERE ki.product_id=products.id AND ki.status='assigned') AS keys_sold
        FROM products ORDER BY created_at DESC
      `;
      return res.status(200).json({ products: rows });
    }

    if (req.method === "POST") {
      const b = req.body || {};
      const { id, name, description = "", category = "Other", emoji = "🎮",
        priceMinor, currency = "MAD", productCode, deliveryType = "apk",
        deliveryUrl = "", imageUrl = null, isMaintenance = false, keys = [], validityDays = 1,
        keyDurationPrices = deliveryType === "key" ? {"1":priceMinor} : {} } = b;
      const validDurationMap = deliveryType !== "key" || (keyDurationPrices && typeof keyDurationPrices === "object" && !Array.isArray(keyDurationPrices) && Object.keys(keyDurationPrices).length > 0 && Object.entries(keyDurationPrices).every(([day, amount]) => ["1","3","7","15","30"].includes(day) && Number.isSafeInteger(amount) && amount >= 1000) && Number(keyDurationPrices["1"]) === priceMinor);
      const types = ["apk", "update", "link", "key"];
      if (typeof id !== "string" || !/^[a-zA-Z0-9_-]{2,80}$/.test(id) ||
          typeof name !== "string" || !name.trim() || name.length > 120 ||
          !Number.isSafeInteger(priceMinor) || priceMinor < 1000 ||
          currency !== "MAD" ||
          typeof description !== "string" || description.length > 2000 ||
          typeof category !== "string" || category.length > 60 ||
          typeof emoji !== "string" || emoji.length > 16 ||
          typeof productCode !== "string" || !/^[A-Za-z0-9_-]{2,40}$/.test(productCode) ||
          !types.includes(deliveryType) || typeof isMaintenance !== "boolean" ||
          ![1,3,7,15,30].includes(validityDays) ||
          (deliveryType === "key" && (!Array.isArray(keys) || keys.length > 1000 ||
            keys.some(k => typeof k !== "string" || k.trim().length < 3 || k.trim().length > 500) ||
            new Set(keys.map(k => k.trim())).size !== keys.length)) ||
          (deliveryType !== "key" && !validUrl(deliveryUrl)) ||
          (imageUrl !== null && !validUrl(imageUrl)) ||
          (deliveryType === "key" && (priceMinor < 1000 || !validDurationMap))) {
        return fail(res, 400, "Check product code, type, URL and price. Paid keys require at least 10 MAD.");
      }
      const isDirect = deliveryType !== "key";
      await sql`
        INSERT INTO products
          (id, product_code, name, description, category, emoji, price_minor, currency,
           delivery_type, delivery_url, image_url, is_active, is_maintenance, validity_days, key_duration_prices)
        VALUES
          (${id}, ${productCode}, ${name.trim()}, ${description}, ${category}, ${emoji},
           ${priceMinor}, ${currency}, ${deliveryType}, ${isDirect ? deliveryUrl.trim() : null},
           ${imageUrl ? imageUrl.trim() : null}, ${isDirect && !isMaintenance}, ${isMaintenance}, ${validityDays}, ${JSON.stringify(deliveryType==="key"?keyDurationPrices:{})}::jsonb)
      `;
      if (deliveryType === "key" && keys.length) {
        for (const key of keys) await sql`INSERT INTO key_inventory (product_id, key_value) VALUES (${id}, ${key.trim()})`;
        if (!isMaintenance) await sql`UPDATE products SET is_active=TRUE WHERE id=${id}`;
      }
      return res.status(201).json({ ok: true, message: isDirect
        ? "Product saved and published."
        : keys.length ? `Key product saved with ${keys.length} keys.` : "Key product saved. Add inventory keys to publish it." });
    }

    if (req.method === "PATCH") {
      const body = req.body || {};
      if (body.action === "update") {
        const { id, name, productCode, priceMinor, description = "", category = "Other",
          emoji = "🎮", deliveryType, deliveryUrl, imageUrl = null, validityDays = 1,
          keyDurationPrices = deliveryType === "key" ? {"1":priceMinor} : {},
          isActive = true, isMaintenance = false } = body;
        const validDurationMap = deliveryType !== "key" || (keyDurationPrices && typeof keyDurationPrices === "object" && !Array.isArray(keyDurationPrices) && Object.keys(keyDurationPrices).length > 0 && Object.entries(keyDurationPrices).every(([day, amount]) => ["1","3","7","15","30"].includes(day) && Number.isSafeInteger(amount) && amount >= 1000) && Number(keyDurationPrices["1"]) === priceMinor);
        const types = ["apk", "update", "link", "key"];
        if (typeof id !== "string" || typeof name !== "string" || !name.trim() || name.length > 120 ||
            typeof productCode !== "string" || !/^[A-Za-z0-9_-]{2,40}$/.test(productCode) ||
            !Number.isSafeInteger(priceMinor) || priceMinor < 1000 ||
            typeof description !== "string" || description.length > 2000 ||
            typeof category !== "string" || category.length > 60 ||
            typeof emoji !== "string" || emoji.length > 16 || !types.includes(deliveryType) ||
            (deliveryType !== "key" && !validUrl(deliveryUrl)) ||
            (imageUrl !== null && !validUrl(imageUrl)) ||
            (deliveryType === "key" && (priceMinor < 1000 || !validDurationMap)) ||
            ![0,1,3,7,15,30].includes(validityDays) ||
            typeof isActive !== "boolean" || typeof isMaintenance !== "boolean")
          return fail(res, 400, "Check all product fields, HTTPS URL and price.");
        const current = await sql`SELECT delivery_type FROM products WHERE id = ${id}`;
        if (!current.length) return fail(res, 404, "Product not found.");
        if (current[0].delivery_type !== deliveryType) {
          const linkedKeys = await sql`SELECT COUNT(*)::int AS count FROM key_inventory WHERE product_id=${id}`;
          if (linkedKeys[0].count > 0) return fail(res, 409, "Delivery type cannot be changed while this product has key inventory.");
        }
        await sql`
          UPDATE products SET product_code=${productCode}, name=${name.trim()},
            description=${description}, category=${category}, emoji=${emoji},
            price_minor=${priceMinor}, delivery_type=${deliveryType},
            delivery_url=CASE WHEN ${deliveryType}='key' THEN NULL ELSE ${(deliveryUrl || "").trim()} END,
            image_url=${imageUrl ? imageUrl.trim() : null},
            validity_days=${validityDays}, key_duration_prices=${JSON.stringify(deliveryType==="key"?keyDurationPrices:{})}::jsonb, is_maintenance=${isMaintenance},
            is_active=CASE WHEN ${isMaintenance} THEN FALSE
              WHEN ${deliveryType}='key' THEN ${isActive} AND EXISTS
                (SELECT 1 FROM key_inventory ki WHERE ki.product_id=products.id AND ki.status='available')
              ELSE ${isActive} END,
            updated_at=NOW()
          WHERE id=${id}
        `;
        return res.status(200).json({ ok: true, updated: true });
      }
      const { id, isMaintenance } = body;
      if (typeof id !== "string" || typeof isMaintenance !== "boolean")
        return fail(res, 400, "Product id and maintenance status are required.");
      const rows = await sql`
        UPDATE products SET is_maintenance = ${isMaintenance},
          is_active = CASE WHEN ${isMaintenance} THEN FALSE
            WHEN delivery_type IN ('apk','update','link') AND delivery_url IS NOT NULL THEN TRUE
            WHEN delivery_type = 'key' THEN EXISTS (SELECT 1 FROM key_inventory ki WHERE ki.product_id=products.id AND ki.status='available')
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
      const sold = await sql`SELECT COUNT(*)::int AS count FROM order_items WHERE product_id=${id}`;
      const assigned = await sql`SELECT COUNT(*)::int AS count FROM key_inventory WHERE product_id=${id} AND status='assigned'`;
      if ((sold[0]?.count || 0) > 0 || (assigned[0]?.count || 0) > 0)
        return fail(res, 409, "This product has sales or assigned keys. Use Hide to preserve order history.");
      await sql`DELETE FROM key_inventory WHERE product_id=${id}`;
      const rows = await sql`DELETE FROM products WHERE id=${id} RETURNING id`;
      if (!rows.length) return fail(res, 404, "Product not found.");
      return res.status(200).json({ ok: true, deleted: true });
    }
    res.setHeader("Allow", "GET, POST, PATCH, DELETE");
    return fail(res, 405, "Method not allowed");
  } catch (error) {
    if (error?.code === "23505") return fail(res, 409, "This product code or ID already exists.");
    console.error("Admin products API failed:", error?.message || error);
    return fail(res, 500, "Admin product operation failed.");
  }
}
