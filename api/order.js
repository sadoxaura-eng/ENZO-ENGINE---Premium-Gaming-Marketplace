import { getDb, ensureSchema } from "../lib/db.js";
export default async function handler(req,res){
 if(req.method!=="GET"){res.setHeader("Allow","GET");return res.status(405).json({error:"Method not allowed"});}
 const id=typeof req.query?.order==="string"?req.query.order:"";
 if(!/^[0-9a-f-]{36}$/i.test(id))return res.status(400).json({error:"Invalid order reference"});
 try{
  const sql=getDb();await ensureSchema(sql);
  const orders=await sql`SELECT id,status,paid_at FROM orders WHERE id=${id} LIMIT 1`;
  if(!orders.length)return res.status(404).json({error:"Order not found"});
  if(orders[0].status!=="paid")return res.status(202).json({status:orders[0].status,keys:[]});
  const keys=await sql`SELECT d.product_name,d.key_value,d.expires_at,d.created_at FROM order_deliveries d JOIN order_items i ON i.id=d.order_item_id WHERE i.order_id=${id} ORDER BY d.id`;
  return res.status(200).json({status:"paid",paidAt:orders[0].paid_at,keys});
 }catch(e){console.error("Order delivery lookup failed:",e?.message||e);return res.status(503).json({error:"Order details temporarily unavailable"});}
}
