import { createHmac, timingSafeEqual } from "node:crypto";
import { getDb, ensureSchema } from "../../lib/db.js";

export const config = { api: { bodyParser: false } };

async function readRawBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  return Buffer.concat(chunks);
}

function safeEqualHex(a, b) {
  if (typeof a !== "string" || typeof b !== "string" ||
      !/^[a-f0-9]{64}$/i.test(a) || !/^[a-f0-9]{64}$/i.test(b)) return false;
  const aa = Buffer.from(a, "hex");
  const bb = Buffer.from(b, "hex");
  return aa.length === bb.length && timingSafeEqual(aa, bb);
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).end();
  }

  const privateKey = process.env.YOUCANPAY_PRIVATE_KEY;
  if (!privateKey) return res.status(503).json({ error: "Webhook is not configured" });

  try {
    const raw = await readRawBody(req);
    const signature = req.headers["x-youcanpay-signature"];
    const expected = createHmac("sha256", privateKey).update(raw).digest("hex");
    if (!safeEqualHex(expected, signature)) return res.status(403).json({ error: "Invalid signature" });

    const event = JSON.parse(raw.toString("utf8"));
    if (event?.event_name !== "transaction.paid") return res.status(200).json({ received: true });

    const transactionId = event?.payload?.transaction?.id;
    if (typeof transactionId !== "string") return res.status(400).json({ error: "Missing transaction id" });

    const verifyResponse = await fetch(
      `https://youcanpay.com/api/v2/transactions/${encodeURIComponent(transactionId)}`,
      { headers: { Accept: "application/json", Authorization: "Basic " + Buffer.from(privateKey + ":").toString("base64") } }
    );
    const transaction = await verifyResponse.json().catch(() => ({}));
    if (!verifyResponse.ok) {
      console.error("Could not verify YouCan Pay transaction:", verifyResponse.status);
      return res.status(502).json({ error: "Transaction verification unavailable" });
    }

    const orderId = transaction?.order_id;
    const amount = Number(transaction?.amount?.amount);
    const currency = transaction?.amount?.currency;
    if (
      transaction?.status !== "paid" ||
      transaction?.is_fully_refunded === true ||
      typeof orderId !== "string" ||
      !Number.isFinite(amount) ||
      currency !== "MAD"
    ) return res.status(200).json({ received: true, verified: false });

    const sql = getDb();
    await ensureSchema(sql);
    const orders = await sql`SELECT id, amount_minor, status FROM orders WHERE id = ${orderId} LIMIT 1`;
    const order = orders[0];
    if (!order) return res.status(200).json({ received: true, ignored: true });

    const paidMinor = Math.round(amount * 100);
    if (paidMinor !== Number(order.amount_minor)) {
      console.error("Payment amount mismatch for order:", orderId);
      return res.status(409).json({ error: "Amount mismatch" });
    }

    const updated = await sql`
      UPDATE orders
      SET status = 'paid',
          provider_transaction_id = ${transactionId},
          paid_at = COALESCE(paid_at, NOW())
      WHERE id = ${orderId} AND status = 'pending'
      RETURNING id
    `;
    const paidOrders = await sql`SELECT id FROM orders WHERE id=${orderId} AND status='paid' AND provider_transaction_id=${transactionId} LIMIT 1`;
    if (!paidOrders.length) return res.status(409).json({ error: "Order payment state mismatch" });

    const items = await sql`SELECT i.id, i.product_id, i.product_name, i.quantity, i.validity_days, p.delivery_type FROM order_items i JOIN products p ON p.id=i.product_id WHERE i.order_id=${orderId} ORDER BY i.id`;
    for (const item of items) {
      if (item.delivery_type !== "key") continue;
      const existing = await sql`SELECT COUNT(*)::int AS count FROM order_deliveries WHERE order_item_id=${item.id}`;
      const missing = Number(item.quantity) - Number(existing[0]?.count || 0);
      if (missing <= 0) continue;
      await sql`
        WITH picked AS (
          SELECT ki.id
          FROM key_inventory ki
          WHERE ki.product_id=${item.product_id} AND ki.status='available'
          ORDER BY ki.id
          FOR UPDATE SKIP LOCKED
          LIMIT ${missing}
        ), claimed AS (
          UPDATE key_inventory ki
          SET status='assigned', assigned_order_id=${orderId},
              assigned_order_item_id=${item.id}, assigned_at=NOW(),
              expires_at=CASE WHEN COALESCE(${item.validity_days},p.validity_days)=0 THEN NULL
                ELSE NOW() + make_interval(days => COALESCE(${item.validity_days},p.validity_days)) END
          FROM picked, products p
          WHERE ki.id=picked.id AND p.id=ki.product_id
          RETURNING ki.id, ki.key_value, ki.expires_at
        )
        INSERT INTO order_deliveries (order_item_id, key_inventory_id, product_name, key_value, expires_at)
        SELECT ${item.id}, id, ${item.product_name}, key_value, expires_at FROM claimed
      `;
    }
    const delivered = await sql`SELECT COUNT(*)::int AS count FROM order_deliveries d JOIN order_items i ON i.id=d.order_item_id WHERE i.order_id=${orderId}`;
    const expectedKeys = items.filter(item => item.delivery_type === "key").reduce((n, item) => n + Number(item.quantity), 0);
    if (Number(delivered[0]?.count || 0) !== expectedKeys) {
      console.error("Paid order is awaiting key inventory:", orderId);
      return res.status(503).json({ error: "Payment confirmed; key delivery is retrying" });
    }
    return res.status(200).json({ received: true, verified: true, keysAssigned: expectedKeys });
  } catch (error) {
    console.error("YouCan Pay webhook failed:", error?.message || error);
    return res.status(500).json({ error: "Webhook processing failed" });
  }
}
