import { getDb, ensureSchema } from "../../lib/db.js";
import { getCustomerFromRequest } from "../../lib/customer-auth.js";

export default async function handler(req,res) {
  res.setHeader("Cache-Control","no-store, max-age=0");
  if(req.method!=="GET") { res.setHeader("Allow","GET"); return res.status(405).json({error:"Method not allowed"}); }
  try {
    const sql=getDb(); await ensureSchema(sql);
    const user=await getCustomerFromRequest(req,sql);
    if(!user) return res.status(401).json({error:"Sign in to view your orders"});
    const rows=await sql`
      SELECT id,status,amount_minor,currency,created_at,paid_at
      FROM orders WHERE LOWER(customer_email)=LOWER(${user.email})
      ORDER BY created_at DESC LIMIT 50
    `;
    const orders=[];
    for(const order of rows) {
      const items=await sql`
        SELECT i.product_name,i.quantity,i.validity_days,
          COALESCE(json_agg(json_build_object('key',d.key_value,'expiresAt',d.expires_at))
            FILTER (WHERE d.id IS NOT NULL),'[]'::json) AS deliveries
        FROM order_items i
        LEFT JOIN order_deliveries d ON d.order_item_id=i.id
        WHERE i.order_id=${order.id}
        GROUP BY i.id ORDER BY i.id
      `;
      orders.push({
        id:order.id,status:order.status,amount:Number(order.amount_minor)/100,
        currency:order.currency,createdAt:order.created_at,paidAt:order.paid_at,items
      });
    }
    return res.status(200).json({orders});
  } catch(error) {
    console.error("Customer orders lookup failed:",error?.message||error);
    return res.status(503).json({error:"Could not load your orders"});
  }
}
