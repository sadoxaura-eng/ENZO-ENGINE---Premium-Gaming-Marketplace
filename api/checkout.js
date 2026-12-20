import { randomUUID, randomBytes, createHash } from "node:crypto";
import { getDb, ensureSchema } from "../lib/db.js";
import { getCustomerFromRequest } from "../lib/customer-auth.js";

function jsonError(res, status, message) {
  return res.status(status).json({ error: message });
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return jsonError(res, 405, "Method not allowed");
  }

  const privateKey = process.env.YOUCANPAY_PRIVATE_KEY;
  const publicKey = process.env.YOUCANPAY_PUBLIC_KEY;
  if (!privateKey || !publicKey) {
    return jsonError(res, 503, "Payment is not configured yet");
  }

  try {
    const cart = Array.isArray(req.body?.items) ? req.body.items : [];
    if (!cart.length || cart.length > 30) return jsonError(res, 400, "Invalid cart");

    const quantities = new Map();
    for (const item of cart) {
      const id = typeof item?.id === "string" ? item.id : "";
      const quantity = Number(item?.quantity);
      const validityDays = Number(item?.validityDays || 0);
      if (!id || !Number.isInteger(quantity) || quantity < 1 || quantity > 10 || ![0,1,3,7,15,30].includes(validityDays)) {
        return jsonError(res, 400, "Invalid cart item");
      }
      quantities.set(id + ":" + validityDays, (quantities.get(id + ":" + validityDays) || 0) + quantity);
    }

    const ids = [...new Set([...quantities.keys()].map(key => key.split(":")[0]))];
    const sql = getDb();
    await ensureSchema(sql);
    const customer = await getCustomerFromRequest(req, sql);
    const customerEmail = customer?.email || null;
    const products = await sql`
      SELECT id, name, price_minor, currency, delivery_type, is_maintenance, validity_days, key_duration_prices,
        (SELECT COUNT(*)::int FROM key_inventory ki WHERE ki.product_id=products.id AND ki.status='available') AS keys_available
      FROM products
      WHERE id = ANY(${ids}::text[])
        AND is_active = TRUE
        AND is_maintenance = FALSE
        AND delivery_type IN ('key','apk','update','link')
    `;

    if (products.length !== ids.length) {
      return jsonError(res, 409, "One or more products are not ready for sale");
    }
    const lineItems = [];
    for (const [cartKey, quantity] of quantities) {
      const [id, dayText] = cartKey.split(":");
      const p = products.find(row => row.id === id), days = Number(dayText);
      if (!p || (p.delivery_type === "key" && (!days || !Object.prototype.hasOwnProperty.call(p.key_duration_prices || {}, String(days))))) return jsonError(res,409,"Selected key duration is unavailable");
      const unitPriceMinor = p.delivery_type === "key" ? Number(p.key_duration_prices[String(days)]) : Number(p.price_minor);
      if (!Number.isSafeInteger(unitPriceMinor) || unitPriceMinor < 1000) return jsonError(res,400,"Invalid product price");
      lineItems.push({product:p,quantity,validityDays:p.delivery_type==="key"?days:null,unitPriceMinor});
    }
    const requestedKeys = new Map();
    for (const line of lineItems) if (line.product.delivery_type === "key") {
      requestedKeys.set(line.product.id, (requestedKeys.get(line.product.id) || 0) + line.quantity);
    }
    if (products.some(p => p.delivery_type === "key" && Number(p.keys_available) < (requestedKeys.get(p.id) || 0))) {
      return jsonError(res, 409, "Not enough keys in stock for one or more products");
    }
    if (products.some(p => p.currency !== "MAD")) {
      return jsonError(res, 409, "Only MAD products are currently supported");
    }

    const amountMinor = lineItems.reduce((sum,line)=>sum+line.unitPriceMinor*line.quantity,0);
    if (!Number.isSafeInteger(amountMinor) || amountMinor < 1000 || amountMinor > 100000000) {
      return jsonError(res, 400, "Order amount is outside the supported range");
    }

    const orderId = randomUUID();
    const accessToken = randomBytes(32).toString("hex");
    const accessTokenHash = createHash("sha256").update(accessToken).digest("hex");
    await sql`
      INSERT INTO orders (id, amount_minor, currency, status, access_token_hash, customer_email)
      VALUES (${orderId}, ${amountMinor}, 'MAD', 'pending', ${accessTokenHash}, ${customerEmail})
    `;
    for (const line of lineItems) {
      await sql`
        INSERT INTO order_items (order_id, product_id, product_name, quantity, unit_price_minor, validity_days)
        VALUES (${orderId}, ${line.product.id}, ${line.product.name}, ${line.quantity}, ${line.unitPriceMinor}, ${line.validityDays})
      `;
    }

    const form = new URLSearchParams({
      amount: String(amountMinor),
      currency: "MAD",
      pri_key: privateKey,
      order_id: orderId,
      success_url: `https://enzo-engine.vercel.app/?payment=processing&order=${orderId}`,
      error_url: `https://enzo-engine.vercel.app/?payment=failed&order=${orderId}`
    });

    const tokenizeUrl = privateKey.startsWith("pri_sandbox_")
      ? "https://youcanpay.com/sandbox/api/tokenize"
      : "https://youcanpay.com/api/tokenize";
    const response = await fetch(tokenizeUrl, {
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" },
      body: form.toString()
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      console.error("YouCan Pay tokenize failed:", response.status, data?.message || data?.error || "unknown");
      await sql`UPDATE orders SET status = 'failed' WHERE id = ${orderId}`;
      return jsonError(res, 502, "Payment provider could not start checkout");
    }

    const tokenId = data?.token?.id || data?.token;
    if (typeof tokenId !== "string" || !tokenId) {
      await sql`UPDATE orders SET status = 'failed' WHERE id = ${orderId}`;
      return jsonError(res, 502, "Payment provider returned an invalid token");
    }

    await sql`UPDATE orders SET provider_token_id = ${tokenId} WHERE id = ${orderId}`;
    return res.status(200).json({ orderId, accessToken, token: tokenId, publicKey, currency: "MAD", amountMinor });
  } catch (error) {
    console.error("Checkout failed:", error?.message || error);
    return jsonError(res, 500, "Could not create checkout");
  }
}
