import { sql } from "drizzle-orm";
import { db } from "@/db/client";
import { ensureCustomerExtrasSchema } from "@/lib/ensure-customer-extras-schema";
import { ensureCounterSaleSchema } from "@/lib/ensure-counter-sale-schema";
import { ensurePaymentSchema } from "@/lib/ensure-payment-schema";
import { splitCash, type CashRow } from "../domain/cash";

/** Incassato vs consumo buoni nel periodo (date locali `from`..`to` inclusi nel fuso dell'attività). */
export async function computeCashSummary(input: { businessId: string; timezone: string; from: string; to: string }) {
  await Promise.all([ensurePaymentSchema(), ensureCustomerExtrasSchema(), ensureCounterSaleSchema()]);
  const { businessId, timezone, from, to } = input;
  const inPeriod = (column: ReturnType<typeof sql>) => sql`(${column} at time zone ${timezone})::date between ${from}::date and ${to}::date`;
  const result = await db.execute(sql`
    select 'APPOINTMENT' as source, p.method, count(*) filter (where p.amount > 0)::int as count, coalesce(sum(p.amount),0) as amount, coalesce(-sum(p.amount) filter (where p.amount < 0),0) as reversals
      from appointment_payments p where p.business_id=${businessId} and ${inPeriod(sql`p.paid_at`)} group by p.method
    union all
    select 'PACKAGE_SALE', cp.payment_method, count(*)::int, coalesce(sum(cp.price),0), 0
      from customer_packages cp where cp.business_id=${businessId} and ${inPeriod(sql`cp.created_at`)} group by cp.payment_method
    union all
    select case when g.kind='PREPAID' then 'PREPAID_SALE' else 'GIFTCARD_SALE' end, g.payment_method, count(*)::int, coalesce(sum(g.initial_amount),0), 0
      from gift_cards g where g.business_id=${businessId} and ${inPeriod(sql`g.created_at`)} group by 1, g.payment_method
    union all
    select 'COUNTER_SALE', s.method, count(*)::int, coalesce(sum(s.total),0), 0
      from counter_sales s where s.business_id=${businessId} and ${inPeriod(sql`s.created_at`)} group by s.method
    union all
    select 'COUNTER_SALE', s.method, 0, -coalesce(sum(s.total),0), coalesce(sum(s.total),0)
      from counter_sales s where s.business_id=${businessId} and s.voided_at is not null and ${inPeriod(sql`s.voided_at`)} group by s.method`);
  const rows = (result.rows as { source: CashRow["source"]; method: string; count: number; amount: string; reversals: string }[])
    .map(r => ({ source: r.source, method: r.method, count: Number(r.count), amount: Number(r.amount), reversals: Number(r.reversals) }));
  return { ...splitCash(rows), rows };
}
