import { getDb, ensureSchema } from "../../lib/db.js";
import { isAdminRequest } from "../../lib/admin-auth.js";
export default async function handler(req,res){
  if(!isAdminRequest(req)) return res.status(401).json({error:"Unauthorized"});
  if(req.method!=="POST"){res.setHeader("Allow","POST");return res.status(405).json({error:"Method not allowed"});}
  try{
    const {productId,keys}=req.body||{};
    if(typeof productId!=="string"||!Array.isArray(keys)||!keys.length||keys.length>1000||
      keys.some(k=>typeof k!=="string"||k.trim().length<3||k.trim().length>500)||
      new Set(keys.map(k=>k.trim())).size!==keys.length) return res.status(400).json({error:"Enter unique keys, one per line."});
    const sql=getDb(); await ensureSchema(sql);
    const product=await sql`SELECT id,delivery_type,is_maintenance FROM products WHERE id=${productId} LIMIT 1`;
    if(!product.length||product[0].delivery_type!=="key") return res.status(404).json({error:"Key product not found"});
    for(const key of keys) await sql`INSERT INTO key_inventory(product_id,key_value) VALUES(${productId},${key.trim()})`;
    if(!product[0].is_maintenance) await sql`UPDATE products SET is_active=TRUE,updated_at=NOW() WHERE id=${productId}`;
    const count=await sql`SELECT COUNT(*)::int AS count FROM key_inventory WHERE product_id=${productId} AND status='available'`;
    return res.status(200).json({ok:true,added:keys.length,available:count[0].count});
  }catch(e){if(e?.code==="23505")return res.status(409).json({error:"One or more keys already exist."});console.error("Key inventory update failed:",e?.message||e);return res.status(500).json({error:"Could not add keys"});}
}
