import { redirect } from "next/navigation";
import { requireBusinessContext } from "@/lib/business-context";
import { AppNav } from "../app-nav";
import { computeCashSummary } from "@/modules/reports/application/cash";
import { computeBusinessReport } from "@/modules/reports/application/report";
import { percentage } from "@/modules/reports/domain/report";

const money = (value: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR" }).format(value);

export default async function StatisticsPage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  const context = await requireBusinessContext();
  if (context.role !== "OWNER") redirect("/app/agenda");
  const query = await searchParams;
  const report = await computeBusinessReport({ businessId: context.businessId, timezone: context.timezone, from: query.from, to: query.to });
  const cash = await computeCashSummary({ businessId: context.businessId, timezone: context.timezone, from: report.from, to: report.to });
  const methodLabel: Record<string, string> = { CASH: "Contanti", CARD: "Carta", TRANSFER: "Bonifico", OTHER: "Altro", PACKAGE: "Sedute pacchetto", GIFT_CARD: "Gift card", PREPAID: "Prepagata" };
  const { from, to, revenue: totalRevenue, previousRevenue, growthPercent: growth, byStaff, byService, byCategory } = report;
  const completed = { length: report.completed };
  const past = { length: report.outcomes.past };
  const customers = { length: report.customers.served };
  const recurringCustomers = report.customers.recurring;
  const lastSixMonths = report.byMonth.map((month) => ({ ...month, label: new Date(`${month.key}-15T12:00:00Z`).toLocaleDateString("it-IT", { month: "short", year: "2-digit" }) }));
  const maxMonth = Math.max(...lastSixMonths.map((month) => month.amount), 1);
  const weekdays = Object.fromEntries(report.byWeekday.map((item) => [item.day, item.count]));
  const timeBands: Record<string, number> = Object.fromEntries(report.byTimeBand.map((item) => [item.band, item.count]));
  const statusRows = [
    { label: "Eseguiti", value: report.outcomes.completed },
    { label: "Cancellati", value: report.outcomes.cancelled },
    { label: "Non presentati", value: report.outcomes.noShow },
  ];

  return <main className="dashboard-shell">
    <AppNav businessName={context.businessName} role={context.role}/>
    <div className="page-heading"><div><p className="eyebrow">Titolare</p><h1>Statistiche e incassi</h1><p className="muted">Ricavi calcolati esclusivamente sugli appuntamenti eseguiti.</p></div><form method="get" className="statistics-filter"><label>Da<input type="date" name="from" defaultValue={from}/></label><label>A<input type="date" name="to" defaultValue={to}/></label><button className="primary-button">Applica periodo</button></form></div>
    <section className="module-grid statistics-kpis">
      <article className="module-card"><h2>{money(totalRevenue)}</h2><p>Incasso nel periodo selezionato</p></article>
      <article className="module-card"><h2>{money(previousRevenue)}</h2><p>Periodo precedente · il periodo scelto è {growth >= 0 ? "+" : ""}{growth}%</p></article>
      <article className="module-card"><h2>{money(completed.length ? totalRevenue / completed.length : 0)}</h2><p>Scontrino medio</p></article>
      <article className="module-card"><h2>{report.completionRatePercent}%</h2><p>Tasso di completamento</p></article>
      <article className="module-card"><h2>{report.appointments}</h2><p>Appuntamenti nel periodo</p></article>
      <article className="module-card"><h2>{completed.length}</h2><p>Servizi eseguiti nel periodo</p></article>
    </section>

    <section className="management-grid">
      <article className="panel"><h2>Incassato nel periodo · {money(Number(cash.collected.total))}</h2><p className="muted">Denaro ricevuto: servizi, vendite di pacchetti, gift card, prepagate e prodotti al banco, al netto degli storni.</p>
        {cash.collected.byMethod.map((row) => <div className="statistics-line" key={row.method}><span>{methodLabel[row.method] ?? row.method}<small>{row.count} incassi</small></span><strong>{money(Number(row.amount))}</strong></div>)}
        <div className="statistics-line"><span>di cui vendite pacchetti</span><strong>{money(Number(cash.collected.packageSales.amount))}</strong></div>
        <div className="statistics-line"><span>di cui gift card / prepagate</span><strong>{money(Number(cash.collected.giftCardSales.amount) + Number(cash.collected.prepaidSales.amount))}</strong></div>
        {Number(cash.collected.counterSales.amount) ? <div className="statistics-line"><span>di cui vendite al banco (prodotti)</span><strong>{money(Number(cash.collected.counterSales.amount))}</strong></div> : null}
        {Number(cash.collected.reversals) ? <div className="statistics-line"><span>Storni (già sottratti)</span><strong>−{money(Number(cash.collected.reversals))}</strong></div> : null}</article>
      <article className="panel"><h2>Consumo buoni · {money(Number(cash.voucherUsage.total))}</h2><p className="muted">Valore già incassato alla vendita e consumato nel periodo: non è nuovo incasso.</p>
        {cash.voucherUsage.byMethod.length ? cash.voucherUsage.byMethod.map((row) => <div className="statistics-line" key={row.method}><span>{methodLabel[row.method] ?? row.method}<small>{row.count} utilizzi</small></span><strong>{money(Number(row.amount))}</strong></div>) : <p className="muted">Nessun utilizzo di pacchetti o carte.</p>}</article>
    </section>

    <section className="management-grid">
      <article className="panel"><h2>Andamento del periodo (massimo 12 mesi)</h2><div className="statistics-bars">{lastSixMonths.map((month) => <div className="statistics-bar-row" key={month.key}><span>{month.label}</span><div><i style={{ width: `${month.amount / maxMonth * 100}%` }}/></div><strong>{money(month.amount)}</strong></div>)}</div></article>
      <article className="panel"><h2>Esito appuntamenti</h2>{statusRows.map((status) => <div className="statistics-line" key={status.label}><span>{status.label}</span><strong>{status.value} · {percentage(status.value, past.length)}%</strong></div>)}<div className="statistics-line"><span>Assenze + cancellazioni</span><strong>{percentage(statusRows[1].value + statusRows[2].value, past.length)}%</strong></div></article>
    </section>

    <section className="module-grid">
      <article className="module-card"><h2>{customers.length}</h2><p>Clienti serviti</p></article>
      <article className="module-card"><h2>{recurringCustomers}</h2><p>Clienti ricorrenti · {percentage(recurringCustomers, customers.length)}%</p></article>
      <article className="module-card"><h2>{report.customers.singleVisit}</h2><p>Clienti con una visita nel periodo</p></article>
      <article className="module-card"><h2>{completed.length && customers.length ? (completed.length / customers.length).toFixed(1) : "0"}</h2><p>Servizi medi per cliente</p></article>
    </section>

    <section className="management-grid">
      <article className="panel"><h2>Incassi per operatore</h2>{byStaff.length ? byStaff.map((row) => <div className="statistics-line" key={row.name}><span><strong>{row.name}</strong><small>{row.count} servizi</small></span><strong>{money(row.amount)}</strong></div>) : <p className="muted">Nessun incasso ancora.</p>}</article>
      <article className="panel"><h2>Servizi più richiesti</h2>{byService.slice(0, 8).map((row) => <div className="statistics-line" key={row.name}><span><strong>{row.name}</strong><small>{percentage(row.count, completed.length)}% degli eseguiti</small></span><strong>{row.count} · {money(row.amount)}</strong></div>)}</article>
    </section>

    {byCategory.length ? <section className="panel statistics-category-panel">
      <div className="dashboard-section-heading"><div><p className="eyebrow">Rendimento del listino</p><h2>Incassi per categoria</h2></div><p className="muted">Nel periodo selezionato</p></div>
      <div className="statistics-category-list">{byCategory.map((row) => <div className="statistics-category-row" key={row.name}>
        <div><strong>{row.name}</strong><small>{row.count} {row.count === 1 ? "servizio eseguito" : "servizi eseguiti"} · media {money(row.amount / row.count)}</small></div>
        <div className="statistics-category-progress"><i style={{ width: `${percentage(row.amount, totalRevenue)}%` }}/></div>
        <strong>{money(row.amount)}</strong><span>{percentage(row.amount, totalRevenue)}% del totale</span>
      </div>)}</div>
    </section> : null}
    <section className="management-grid">
      <article className="panel"><h2>Giorni più richiesti</h2>{Object.entries(weekdays).sort((a, b) => b[1] - a[1]).map(([day, count]) => <div className="statistics-line" key={day}><span className="capitalize">{day}</span><strong>{count} · {percentage(count, completed.length)}%</strong></div>)}</article>
      <article className="panel"><h2>Fasce orarie</h2>{["Mattina", "Pomeriggio", "Sera"].map((band) => <div className="statistics-line" key={band}><span>{band}</span><strong>{timeBands[band] ?? 0} · {percentage(timeBands[band] ?? 0, completed.length)}%</strong></div>)}</article>
    </section>
  </main>;
}
