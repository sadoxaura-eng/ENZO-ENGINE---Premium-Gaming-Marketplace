import { getDb, ensureSchema } from "../../lib/db.js";
import { isAdminRequest } from "../../lib/admin-auth.js";
export default async function handler(req,res){
 if(!isAdminRequest(req))return res.status(401).json({error:"Unauthorized"});
 if(req.method!=="GET"){res.setHeader("Allow","GET");return res.status(405).json({error:"Method not allowed"});}
 try{
  const sql=getDb();await ensureSchema(sql);
  const [totals,today,active,days]=await Promise.all([
   sql`SELECT COUNT(*)::int AS unique_visitors,COALESCE(SUM(total_visits),0)::int AS page_views FROM site_visitors`,
   sql`SELECT COUNT(*)::int AS unique_visitors,COALESCE(SUM(views),0)::int AS page_views FROM site_visit_days WHERE visit_date=CURRENT_DATE`,
   sql`SELECT COUNT(*)::int AS active_now FROM site_visitors WHERE last_seen>NOW()-INTERVAL '5 minutes'`,
   sql`SELECT visit_date::text AS date,COUNT(*)::int AS visitors,COALESCE(SUM(views),0)::int AS views FROM site_visit_days WHERE visit_date>=CURRENT_DATE-6 GROUP BY visit_date ORDER BY visit_date`
  ]);
  return res.status(200).json({totalVisitors:totals[0].unique_visitors,totalViews:totals[0].page_views,todayVisitors:today[0].unique_visitors,todayViews:today[0].page_views,activeNow:active[0].active_now,last7Days:days});
 }catch(error){console.error("Analytics summary failed:",error?.message||error);return res.status(503).json({error:"Could not load analytics"});}
}