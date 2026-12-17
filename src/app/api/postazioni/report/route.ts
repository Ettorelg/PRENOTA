import { sql } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db/client";
import { authenticateStation } from "@/lib/stations/auth";
import { requireOperatorPermission } from "@/lib/stations/operator-auth";
import { computeCashSummary } from "@/modules/reports/application/cash";
import { computeBusinessReport } from "@/modules/reports/application/report";

/**
 * Stesse cifre di /app/statistics (ricavi sugli appuntamenti COMPLETED) + cassa del periodo:
 * `collected` = denaro incassato (servizi + vendite pacchetti/gift card/prepagate, al netto degli storni),
 * `voucherUsage` = consumo di buoni già incassati (sedute pacchetto, gift card, prepagate).
 * `paymentsByMethod` resta per compatibilità e coincide con `collected.byMethod`.
 */
export async function GET(request: NextRequest) {
  const device = await authenticateStation(request);
  if (device instanceof NextResponse) return device;
  const operator = await requireOperatorPermission(request, device, "report.view");
  if (operator instanceof NextResponse) return operator;
  const params = request.nextUrl.searchParams;
  const [business] = (await db.execute(sql`select timezone from businesses where id=${device.businessId}`)).rows as { timezone: string }[];
  const timezone = business?.timezone ?? "Europe/Rome";
  const report = await computeBusinessReport({ businessId: device.businessId, timezone, from: params.get("from"), to: params.get("to") });
  const cash = await computeCashSummary({ businessId: device.businessId, timezone, from: report.from, to: report.to });
  const fixed = (value: number) => value.toFixed(2);
  return NextResponse.json({
    ...report,
    revenue: fixed(report.revenue), previousRevenue: fixed(report.previousRevenue), averageTicket: fixed(report.averageTicket),
    customers: { ...report.customers, servicesPerCustomer: Number(report.customers.servicesPerCustomer.toFixed(1)) },
    byMonth: report.byMonth.map(m => ({ ...m, amount: fixed(m.amount) })),
    byStaff: report.byStaff.map(r => ({ ...r, amount: fixed(r.amount) })), byService: report.byService.map(r => ({ ...r, amount: fixed(r.amount) })), byCategory: report.byCategory.map(r => ({ ...r, amount: fixed(r.amount) })),
    collected: cash.collected, voucherUsage: cash.voucherUsage,
    paymentsByMethod: cash.collected.byMethod,
    timezone,
  }, { headers: { "Cache-Control": "no-store" } });
}
