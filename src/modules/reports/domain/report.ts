import { zonedLocalToUtc } from "@/modules/availability/domain/timezone";

export type ReportRow = { id: string; customerId: string; price: string; startsAt: Date; status: string; service: string; categoryId: string; category: string; staff: string; staffId: string };
export type Ranked = { name: string; count: number; amount: number };

const validDate = (value?: string | null) => /^\d{4}-\d{2}-\d{2}$/.test(value ?? "");
const addDay = (value: string) => { const date = new Date(`${value}T12:00:00Z`); date.setUTCDate(date.getUTCDate() + 1); return date.toISOString().slice(0, 10); };
export const percentage = (value: number, total: number) => total ? Math.round(value / total * 100) : 0;

/** Periodo del report (date locali inclusive). Date non valide o invertite → oggi. */
export function reportPeriod(input: { from?: string | null; to?: string | null; timezone: string; now: Date }) {
  const todayKey = new Intl.DateTimeFormat("en-CA", { timeZone: input.timezone }).format(input.now);
  let from = validDate(input.from) ? input.from! : todayKey, to = validDate(input.to) ? input.to! : todayKey;
  if (from > to) { from = todayKey; to = todayKey; }
  const start = zonedLocalToUtc(`${from}T00:00`, input.timezone), end = zonedLocalToUtc(`${addDay(to)}T00:00`, input.timezone);
  return { from, to, start, end, previousStart: new Date(start.getTime() - (end.getTime() - start.getTime())) };
}

function rank(rows: ReportRow[], key: (row: ReportRow) => string, name: (row: ReportRow) => string) {
  return Object.values(rows.reduce<Record<string, Ranked>>((map, row) => {
    const k = key(row); map[k] ??= { name: name(row), count: 0, amount: 0 }; map[k].count++; map[k].amount += Number(row.price); return map;
  }, {}));
}

/** Statistiche del periodo (ricavi solo su appuntamenti COMPLETED, come /app/statistics). */
export function buildReport(allRows: ReportRow[], input: { from?: string | null; to?: string | null; timezone: string; now: Date }) {
  const period = reportPeriod(input), { timezone, now } = input;
  const rows = allRows.filter(row => row.startsAt >= period.start && row.startsAt < period.end);
  const previousRows = allRows.filter(row => row.startsAt >= period.previousStart && row.startsAt < period.start);
  const monthFormatter = new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit" });
  const weekdayFormatter = new Intl.DateTimeFormat("it-IT", { timeZone: timezone, weekday: "long" });
  const hourFormatter = new Intl.DateTimeFormat("it-IT", { timeZone: timezone, hour: "2-digit", hour12: false });
  const completed = rows.filter(row => row.status === "COMPLETED"), past = rows.filter(row => row.startsAt <= now);
  const revenue = completed.reduce((sum, row) => sum + Number(row.price), 0);
  const previousRevenue = previousRows.filter(row => row.status === "COMPLETED").reduce((sum, row) => sum + Number(row.price), 0);
  const growthPercent = previousRevenue ? Math.round((revenue - previousRevenue) / previousRevenue * 100) : revenue ? 100 : 0;
  const customerVisits = completed.reduce<Record<string, number>>((map, row) => { map[row.customerId] = (map[row.customerId] ?? 0) + 1; return map; }, {});
  const visits = Object.values(customerVisits);
  const months: string[] = [];
  const cursor = new Date(`${period.from.slice(0, 7)}-01T12:00:00Z`), last = new Date(`${period.to.slice(0, 7)}-01T12:00:00Z`);
  while (cursor <= last) { months.push(cursor.toISOString().slice(0, 7)); cursor.setUTCMonth(cursor.getUTCMonth() + 1); }
  const pastCompleted = past.filter(row => row.status === "COMPLETED").length, cancelled = past.filter(row => row.status === "CANCELLED").length, noShow = past.filter(row => row.status === "NO_SHOW").length;
  const weekdays = completed.reduce<Record<string, number>>((map, row) => { const day = weekdayFormatter.format(row.startsAt); map[day] = (map[day] ?? 0) + 1; return map; }, {});
  const bands = completed.reduce<Record<string, number>>((map, row) => { const hour = Number(hourFormatter.format(row.startsAt)); const band = hour < 12 ? "Mattina" : hour < 18 ? "Pomeriggio" : "Sera"; map[band] = (map[band] ?? 0) + 1; return map; }, {});
  return {
    from: period.from, to: period.to,
    revenue, previousRevenue, growthPercent,
    averageTicket: completed.length ? revenue / completed.length : 0,
    completionRatePercent: percentage(pastCompleted, past.length),
    appointments: rows.length, completed: completed.length,
    outcomes: { past: past.length, completed: pastCompleted, cancelled, noShow, lostPercent: percentage(cancelled + noShow, past.length) },
    customers: { served: visits.length, recurring: visits.filter(count => count >= 2).length, singleVisit: visits.filter(count => count === 1).length, servicesPerCustomer: completed.length && visits.length ? completed.length / visits.length : 0 },
    byMonth: months.slice(-12).map(key => ({ key, amount: completed.filter(row => monthFormatter.format(row.startsAt) === key).reduce((sum, row) => sum + Number(row.price), 0) })),
    byStaff: rank(completed, row => row.staffId, row => row.staff).sort((a, b) => b.amount - a.amount),
    byService: rank(completed, row => row.service, row => row.service).sort((a, b) => b.count - a.count),
    byCategory: rank(completed, row => row.categoryId, row => row.category).sort((a, b) => b.amount - a.amount),
    byWeekday: Object.entries(weekdays).sort((a, b) => b[1] - a[1]).map(([day, count]) => ({ day, count })),
    byTimeBand: ["Mattina", "Pomeriggio", "Sera"].map(band => ({ band, count: bands[band] ?? 0 })),
  };
}
export type BusinessReport = ReturnType<typeof buildReport>;
