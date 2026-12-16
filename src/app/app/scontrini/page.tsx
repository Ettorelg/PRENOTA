import { sql } from "drizzle-orm";
import { redirect } from "next/navigation";
import { db } from "@/db/client";
import { requireBusinessContext } from "@/lib/business-context";
import { ensureStationSchema } from "@/lib/stations/schema";
import { AppNav } from "../app-nav";
import { StationNotice } from "../station-notice";

type Receipt = { id: string; created_at: Date; amount: string; outcome: string; document_number: string | null; device: string; customer: string | null };
const outcomeLabel: Record<string, string> = { EMITTED: "Emesso", UNCERTAIN: "Esito incerto", FAILED: "Non emesso" };
const money = (value: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR" }).format(value);

export default async function ReceiptsPage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  const c = await requireBusinessContext();
  if (c.role !== "OWNER") redirect("/app/agenda");
  await ensureStationSchema();
  const query = await searchParams;
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: c.timezone }).format(new Date());
  const valid = (value?: string) => value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : undefined;
  const from = valid(query.from) ?? `${today.slice(0, 7)}-01`;
  const to = valid(query.to) ?? today;
  const result = await db.execute(sql`select r.id, r.created_at, r.amount, r.outcome, r.document_number, d.name as device, cr.name as customer
    from fiscal_receipts r join station_devices d on d.id=r.device_id
    left join appointments a on a.id=r.appointment_id left join customer_relations cr on cr.id=a.customer_relation_id
    where r.business_id=${c.businessId} and (r.created_at at time zone ${c.timezone})::date between ${from}::date and ${to}::date
    order by r.created_at desc limit 500`);
  const receipts = result.rows as Receipt[];
  const emitted = receipts.filter(r => r.outcome === "EMITTED");
  const total = emitted.reduce((sum, r) => sum + Number(r.amount), 0);
  const issues = receipts.filter(r => r.outcome !== "EMITTED").length;
  const fmt = (d: Date) => new Date(d).toLocaleString("it-IT", { dateStyle: "short", timeStyle: "short", timeZone: c.timezone });
  return <main className="dashboard-shell">
    <AppNav businessName={c.businessName} role={c.role}/>
    <section className="page-heading"><div><p className="eyebrow">Report · <span className="readonly-badge">Sola consultazione</span></p><h1>Scontrini fiscali</h1><p className="muted">Documenti emessi dalle postazioni tramite il registratore telematico.</p></div></section>
    <StationNotice>Gli scontrini si emettono all’incasso dalla postazione. Qui trovi lo storico sincronizzato.</StationNotice>
    <form className="compact-form" method="get" style={{ marginBottom: 18 }}><label>Dal<input type="date" name="from" defaultValue={from}/></label><label>Al<input type="date" name="to" defaultValue={to}/></label><button className="ghost-button">Filtra</button></form>
    <section className="dash-kpis">
      <div className="dash-kpi"><span>Totale emesso</span><strong>{money(total)}</strong><small>{emitted.length} scontrini</small></div>
      <div className="dash-kpi"><span>Da verificare</span><strong>{issues}</strong><small>Esito incerto o non emesso</small></div>
    </section>
    <section className="dash-card">
      <h2>Elenco scontrini</h2>
      {receipts.length ? <ul className="dash-list">{receipts.map(r => <li key={r.id}><span><strong>{money(Number(r.amount))}</strong>{r.customer ? ` · ${r.customer}` : ""}<small>{fmt(r.created_at)} · {r.device}{r.document_number ? ` · n. ${r.document_number}` : ""}</small></span><em>{outcomeLabel[r.outcome] ?? r.outcome}</em></li>)}</ul> : <div className="empty-state">Nessuno scontrino nel periodo selezionato.</div>}
    </section>
  </main>;
}
