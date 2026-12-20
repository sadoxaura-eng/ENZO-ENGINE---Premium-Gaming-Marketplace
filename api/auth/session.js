import { getDb, ensureSchema } from "../../lib/db.js";
import { getCustomerFromRequest, getCustomerToken, customerTokenHash, clearCustomerSessionCookie } from "../../lib/customer-auth.js";

export default async function handler(req,res) {
  res.setHeader("Cache-Control","no-store, max-age=0");
  if(req.method==="GET") {
    try {
      const sql=getDb(); await ensureSchema(sql);
      const user=await getCustomerFromRequest(req,sql);
      return res.status(200).json(user ? {
        authenticated:true,
        user:{name:user.display_name,email:user.email,picture:user.picture_url}
      } : {authenticated:false});
    } catch(error) {
      console.error("Customer session lookup failed:",error?.message||error);
      return res.status(503).json({error:"Account service is temporarily unavailable"});
    }
  }
  if(req.method==="DELETE") {
    try {
      const token=getCustomerToken(req);
      if(token) {
        const sql=getDb(); await ensureSchema(sql);
        await sql`DELETE FROM customer_sessions WHERE token_hash=${customerTokenHash(token)}`;
      }
      res.setHeader("Set-Cookie",clearCustomerSessionCookie());
      return res.status(200).json({ok:true});
    } catch(error) {
      console.error("Customer logout failed:",error?.message||error);
      res.setHeader("Set-Cookie",clearCustomerSessionCookie());
      return res.status(200).json({ok:true});
    }
  }
  res.setHeader("Allow","GET, DELETE");
  return res.status(405).json({error:"Method not allowed"});
}
