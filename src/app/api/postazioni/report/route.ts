import { sql } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db/client";
import { authenticateStation } from "@/lib/stations/auth";
import { computeBusinessReport } from "@/modules/reports/application/report";

/** Stesse cifre di /app/statistics (ricavi sugli appuntamenti COMPLETED) + incassi per metodo nel periodo. */
export async function GET(request: NextRequest) {
  const device = await authenticateStation(request);
  if (device instanceof NextResponse) return device;
  const params = request.nextUrl.searchParams;
  const [business] = (await db.execute(sql`select timezone from businesses where id=${device.businessId}`)).rows as { timezone: string }[];
  const timezone = business?.timezone ?? "Europe/Rome";
  const report = await computeBusinessReport({ businessId: device.businessId, timezone, from: params.get("from"), to: params.get("to") });
  const methods = (await db.execute(sql`select p.method, count(*)::int as count, coalesce(sum(p.amount),0) as amount from appointment_payments p
    where p.business_id=${device.businessId} and (p.paid_at at time zone ${timezone})::date between ${report.from}::date and ${report.to}::date group by p.method order by p.method`)).rows as { method: string; count: number; amount: string }[];
  const fixed = (value: number) => value.toFixed(2);
  return NextResponse.json({
    ...report,
    revenue: fixed(report.revenue), previousRevenue: fixed(report.previousRevenue), averageTicket: fixed(report.averageTicket),
    customers: { ...report.customers, servicesPerCustomer: Number(report.customers.servicesPerCustomer.toFixed(1)) },
    byMonth: report.byMonth.map(m => ({ ...m, amount: fixed(m.amount) })),
    byStaff: report.byStaff.map(r => ({ ...r, amount: fixed(r.amount) })), byService: report.byService.map(r => ({ ...r, amount: fixed(r.amount) })), byCategory: report.byCategory.map(r => ({ ...r, amount: fixed(r.amount) })),
    paymentsByMethod: methods.map(m => ({ method: m.method, count: Number(m.count), amount: Number(m.amount).toFixed(2) })),
    timezone,
  }, { headers: { "Cache-Control": "no-store" } });
}
