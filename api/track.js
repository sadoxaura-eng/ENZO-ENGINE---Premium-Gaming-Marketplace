import { getDb, ensureSchema } from "../lib/db.js";
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export default async function handler(req,res){
 if(req.method!=="POST"){res.setHeader("Allow","POST");return res.status(405).json({error:"Method not allowed"});}
 const {visitorId,event}=req.body||{};
 if(typeof visitorId!=="string"||!UUID.test(visitorId)||!["pageview","heartbeat"].includes(event))return res.status(400).json({error:"Invalid analytics event"});
 try{
  const sql=getDb();await ensureSchema(sql);
  if(event==="pageview"){
   await sql`INSERT INTO site_visitors(visitor_id) VALUES(${visitorId}::uuid)
    ON CONFLICT(visitor_id) DO UPDATE SET last_seen=NOW(),total_visits=site_visitors.total_visits+1`;
   await sql`INSERT INTO site_visit_days(visitor_id,visit_date,views,last_seen) VALUES(${visitorId}::uuid,CURRENT_DATE,1,NOW())
    ON CONFLICT(visitor_id,visit_date) DO UPDATE SET views=site_visit_days.views+1,last_seen=NOW()`;
  }else{
   await sql`UPDATE site_visitors SET last_seen=NOW() WHERE visitor_id=${visitorId}::uuid`;
   await sql`UPDATE site_visit_days SET last_seen=NOW() WHERE visitor_id=${visitorId}::uuid AND visit_date=CURRENT_DATE`;
  }
  return res.status(204).end();
 }catch(error){console.error("Analytics tracking failed:",error?.message||error);return res.status(503).json({error:"Analytics temporarily unavailable"});}
}