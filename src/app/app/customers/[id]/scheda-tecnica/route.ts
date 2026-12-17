import { sql } from "drizzle-orm";
import { db } from "@/db/client";
import { requireBusinessContext } from "@/lib/business-context";
import { techCardHtml, techEntries, techTypes } from "@/modules/customers/application/tech-card";

/** Scheda tecnica stampabile (si apre la finestra di stampa del browser). */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const context = await requireBusinessContext();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response("Cliente non valido.", { status: 400 });
  const [customer] = (await db.execute(sql`select name from customer_relations where id=${id} and business_id=${context.businessId}`)).rows as { name: string }[];
  if (!customer) return new Response("Cliente non trovato.", { status: 404 });
  const [types, entries] = await Promise.all([techTypes(context.businessId), techEntries(context.businessId, id)]);
  const html = techCardHtml({ businessName: context.businessName, customerName: customer.name, types, entries }).replace("</body>", "<script>window.onload=()=>window.print()</script></body>");
  return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
}
