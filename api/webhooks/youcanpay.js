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

    await sql`
      UPDATE orders
      SET status = 'paid',
          provider_transaction_id = ${transactionId},
          paid_at = COALESCE(paid_at, NOW())
      WHERE id = ${orderId} AND status = 'pending'
    `;
    return res.status(200).json({ received: true, verified: true });
  } catch (error) {
    console.error("YouCan Pay webhook failed:", error?.message || error);
    return res.status(500).json({ error: "Webhook processing failed" });
  }
}
