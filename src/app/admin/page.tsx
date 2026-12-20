import Link from "next/link";
import { LogoutButton } from "@/app/app/logout-button";
import { computeKpis, euro, licenceOfRow } from "@/lib/admin/kpis";
import { loadAdminOverview } from "@/lib/admin/overview";
import { getEntry, UPDATE_APPS } from "@/lib/app-updates/manifest";
import { listPlans } from "@/lib/billing/service";
import { automaticTaxEnabled, billingConfigured, fixedTaxRateId, webhookConfigured } from "@/lib/billing/stripe";
import { BUSINESS_TYPES, BUSINESS_TYPE_LABELS, OPTIONAL_MODULES } from "@/lib/business-settings";
import { requireSuperAdmin, superAdminUserId } from "@/lib/super-admin";
import { BusinessTable } from "./business-table";
import { grantLicense } from "./licenses/actions";
import { savePlan, togglePlanActive } from "./plans/actions";
import "./admin.css";

export const dynamic = "force-dynamic";

const NOTICES: Record<string, string> = {
  saved: "Modifica salvata.", created: "Licenza creata.", deleted: "Salone eliminato.",
  commission: "Commissione pagamenti online salvata (vale per i nuovi pagamenti).", "commission-invalid": "Commissione non valida: indica una percentuale tra 1,5 e 99,99 con al massimo due decimali.",
  subscription: "Sospensione manuale rimossa, ma la licenza resta sospesa per lo stato dell’abbonamento: concedi un omaggio o una nuova prova.",
};
const price = (cents: number | null) => cents == null ? "" : (cents / 100).toFixed(2);
const shortDate = (value: string | Date | null | undefined) => value ? new Date(value).toLocaleDateString("it-IT", { timeZone: "Europe/Rome", day: "2-digit", month: "2-digit" }) : "—";

export default async function AdminDashboardPage({ searchParams }: { searchParams: Promise<{ notice?: string; saved?: string; error?: string }> }) {
  const administrator = await requireSuperAdmin();
  const query = await searchParams;
  const [overview, plans, manifests] = await Promise.all([
    loadAdminOverview(), listPlans(),
    Promise.all(UPDATE_APPS.map(async app => ({ app, entry: await getEntry(app).catch(() => null) }))),
  ]);
  const now = new Date();
  const kpis = computeKpis(overview.rows, plans, now);
  const byId = new Map(overview.rows.map(row => [row.id, row]));
  const trialsEnding = overview.rows.map(row => ({ row, state: licenceOfRow(row, now) }))
    .filter(({ state }) => state.active && state.kind === "trial" && state.daysLeft <= 7)
    .sort((a, b) => (a.state.active && a.state.kind === "trial" ? a.state.daysLeft : 0) - (b.state.active && b.state.kind === "trial" ? b.state.daysLeft : 0));
  const pastDue = overview.rows.filter(row => row.status === "past_due");
  const notice = query.notice ? NOTICES[query.notice] : query.saved ? "Piano salvato." : null;
  const categories = Object.fromEntries(BUSINESS_TYPES.map(type => [type, BUSINESS_TYPE_LABELS[type]]));
  const alertCount = trialsEnding.length + pastDue.length + overview.webhookErrors.length;

  const kpiTiles: { label: string; value: string | number; sub?: string; tone?: string; testid?: string }[] = [
    { label: "Saloni", value: kpis.total, sub: `${overview.users} account`, testid: "kpi-total" },
    { label: "Attivi", value: kpis.active, sub: `${kpis.paid} paganti`, tone: "ok", testid: "kpi-active" },
    { label: "In prova", value: kpis.trial, sub: `${kpis.trialsEnding7} scadono in 7 gg`, tone: kpis.trialsEnding7 ? "warn" : undefined },
    { label: "Sospesi/scaduti", value: kpis.suspended, sub: `${kpis.pastDue} in ritardo`, tone: kpis.suspended ? "bad" : undefined },
    { label: "Omaggio/legacy", value: kpis.free },
    { label: "MRR stimato", value: euro(kpis.mrrCents), sub: `ARR ${euro(kpis.arrCents)}`, testid: "kpi-mrr" },
    { label: "Nuovi 30 gg", value: kpis.new30 },
    { label: "Postazioni online", value: kpis.stationsOnline, sub: `su ${kpis.stationsTotal} attivate · 24 h` },
    { label: "Errori 7 gg", value: overview.reminderFailures7d + overview.webhookErrors7d, sub: `${overview.reminderFailures7d} promemoria · ${overview.webhookErrors7d} webhook`, tone: overview.reminderFailures7d + overview.webhookErrors7d ? "bad" : "ok" },
  ];

  return <main className="adm-shell" data-testid="admin-dashboard">
    <header className="adm-topbar">
      <div><strong>Alpha Prenota</strong><span>Super admin · {administrator.email}</span></div>
      <nav>
        <details className="adm-menu adm-new"><summary className="adm-btn primary">+ Nuova licenza</summary>
          <form action={grantLicense} className="adm-menu-pop adm-grant">
            <input type="hidden" name="returnTo" value="/admin"/>
            <input name="email" type="email" placeholder="Email titolare (già registrato)" required/>
            <input name="businessName" placeholder="Nome attività" required/>
            <input name="locationName" placeholder="Sede" defaultValue="Sede principale" required/>
            <select name="businessType" defaultValue="BEAUTY">{BUSINESS_TYPES.map(type => <option key={type} value={type}>{BUSINESS_TYPE_LABELS[type]}</option>)}</select>
            <select name="licenceType" defaultValue="comped"><option value="comped">Omaggio</option><option value="trial">Prova, poi abbonamento</option></select>
            <select name="timezone" defaultValue="Europe/Rome"><option>Europe/Rome</option><option>Europe/Paris</option><option>Europe/London</option></select>
            <button className="adm-btn primary">Abilita</button>
          </form>
        </details>
        <Link className="adm-btn" href="/admin/licenses">Account utenti</Link>
        <Link className="adm-btn" href="/account/connections?next=/admin">Account</Link>
        <LogoutButton/>
      </nav>
    </header>
    {notice ? <p className="adm-flash ok" role="status">{notice}</p> : null}
    {query.error ? <p className="adm-flash bad" role="alert">{query.error}</p> : null}

    <section className="adm-kpis" data-testid="admin-kpis">{kpiTiles.map(tile => <div key={tile.label} className={`adm-kpi ${tile.tone ?? ""}`} data-testid={tile.testid}><span>{tile.label}</span><strong>{tile.value}</strong>{tile.sub ? <small>{tile.sub}</small> : null}</div>)}</section>

    <div className="adm-grid">
      <BusinessTable rows={overview.rows} plans={plans.map(p => ({ id: p.id, name: p.name, maxStations: p.maxStations, maxStaff: p.maxStaff }))} categories={categories} now={now.getTime()}/>

      <aside className="adm-side">
        <section className="adm-card" data-testid="admin-alerts">
          <h2>Avvisi <small>{alertCount}</small></h2>
          {alertCount === 0 ? <p className="adm-hint">Nessun avviso: tutto in ordine.</p> : <ul className="adm-alerts">
            {trialsEnding.map(({ row, state }) => <li key={`t${row.id}`} className="warn"><b>Prova</b> {row.name}<span>{state.active && state.kind === "trial" ? `${state.daysLeft} gg` : ""}</span></li>)}
            {pastDue.map(row => <li key={`p${row.id}`} className="bad"><b>Ritardo</b> {row.name}<span>dal {shortDate(row.pastDueSince)}</span></li>)}
            {overview.webhookErrors.map(e => <li key={e.id} className="bad" title={e.error}><b>Webhook</b> {e.type}{e.businessId && byId.get(e.businessId) ? ` · ${byId.get(e.businessId)!.name}` : ""}<span>{shortDate(e.receivedAt)}</span></li>)}
          </ul>}
          <p className="adm-hint">Stripe: {billingConfigured() ? "configurato" : "non configurato"} · webhook {webhookConfigured() ? "ok" : "mancante"} · IVA {automaticTaxEnabled() ? "Stripe Tax" : fixedTaxRateId() ? "aliquota fissa" : "NON configurata"} · accesso superadmin {superAdminUserId() ? "legato all'account" : `solo email (imposta SUPERADMIN_USER_ID=${administrator.id} su Railway)`}</p>
        </section>

        <section className="adm-card" data-testid="admin-updates">
          <h2>App pubblicate</h2>
          <ul className="adm-updates">{manifests.map(({ app, entry }) => <li key={app}><b>{app}</b>{entry ? <><span>v{entry.versionName} <small>({entry.versionCode})</small></span><small>{shortDate(entry.publishedAt)}</small></> : <span className="adm-hint">non pubblicata</span>}</li>)}</ul>
        </section>
      </aside>

      <section className="adm-card adm-plans" id="piani" data-testid="admin-plans">
        <h2>Piani <small>prezzi IVA esclusa · vuoto = illimitato</small></h2>
        {plans.map(plan => <form key={plan.id} id={`plan-${plan.id}`} action={savePlan} hidden>
          <input type="hidden" name="id" value={plan.id}/><input type="hidden" name="returnTo" value="/admin"/>
          <input type="hidden" name="description" value={plan.description ?? ""}/><input type="hidden" name="sortOrder" value={plan.sortOrder}/>
          {OPTIONAL_MODULES.filter(m => plan.modules.includes(m)).map(m => <input key={m} type="hidden" name={`module_${m}`} value="on"/>)}
          {plan.whatsappReminders ? <input type="hidden" name="whatsappReminders" value="on"/> : null}
          {plan.active ? <input type="hidden" name="active" value="on"/> : null}
        </form>)}
        <form id="plan-new" action={savePlan} hidden><input type="hidden" name="id" value=""/><input type="hidden" name="returnTo" value="/admin"/><input type="hidden" name="description" value=""/><input type="hidden" name="sortOrder" value={plans.length * 10}/>{OPTIONAL_MODULES.map(m => <input key={m} type="hidden" name={`module_${m}`} value="on"/>)}<input type="hidden" name="whatsappReminders" value="on"/></form>
        <div className="adm-table-wrap"><table className="adm-table adm-plan-table">
          <thead><tr><th>Codice</th><th>Nome</th><th className="num">€/mese</th><th className="num">€/anno</th><th>Price mensile</th><th>Price annuale</th><th className="num">Postaz.</th><th className="num">Staff</th><th className="num">Prova gg</th><th>In vendita</th><th/></tr></thead>
          <tbody>
            {plans.map(plan => { const f = `plan-${plan.id}`; return <tr key={plan.id} data-testid={`plan-row-${plan.code}`}>
              <td data-label="Codice"><input form={f} name="code" defaultValue={plan.code} required aria-label="Codice"/></td>
              <td data-label="Nome"><input form={f} name="name" defaultValue={plan.name} required aria-label="Nome"/></td>
              <td data-label="€/mese" className="num"><input form={f} name="monthlyPrice" defaultValue={price(plan.monthlyPriceCents)} inputMode="decimal" aria-label="Prezzo mensile"/></td>
              <td data-label="€/anno" className="num"><input form={f} name="yearlyPrice" defaultValue={price(plan.yearlyPriceCents)} inputMode="decimal" aria-label="Prezzo annuale"/></td>
              <td data-label="Price mensile"><input form={f} name="stripePriceMonthly" defaultValue={plan.stripePriceMonthly ?? ""} placeholder="price_…" aria-label="Stripe price mensile"/></td>
              <td data-label="Price annuale"><input form={f} name="stripePriceYearly" defaultValue={plan.stripePriceYearly ?? ""} placeholder="price_…" aria-label="Stripe price annuale"/></td>
              <td data-label="Postazioni" className="num"><input form={f} name="maxStations" defaultValue={plan.maxStations ?? ""} inputMode="numeric" placeholder="∞" aria-label="Max postazioni"/></td>
              <td data-label="Staff" className="num"><input form={f} name="maxStaff" defaultValue={plan.maxStaff ?? ""} inputMode="numeric" placeholder="∞" aria-label="Max staff"/></td>
              <td data-label="Prova gg" className="num"><input form={f} name="trialDays" type="number" min={0} max={365} defaultValue={plan.trialDays} aria-label="Giorni di prova"/></td>
              <td data-label="In vendita"><form action={togglePlanActive}><input type="hidden" name="planId" value={plan.id}/><input type="hidden" name="returnTo" value="/admin"/><input type="hidden" name="active" value={String(!plan.active)}/><button className={`adm-toggle${plan.active ? " on" : ""}`} aria-pressed={plan.active} aria-label={plan.active ? "Ritira dalla vendita" : "Metti in vendita"}><i/></button></form></td>
              <td><button form={f} className="adm-btn">Salva</button> <Link className="adm-link" href="/admin/plans" title="Moduli e descrizione">moduli</Link></td>
            </tr>; })}
            <tr className="adm-new-row">
              <td data-label="Codice"><input form="plan-new" name="code" placeholder="nuovo-piano" required aria-label="Codice nuovo piano"/></td>
              <td data-label="Nome"><input form="plan-new" name="name" placeholder="Nome" required aria-label="Nome nuovo piano"/></td>
              <td data-label="€/mese" className="num"><input form="plan-new" name="monthlyPrice" inputMode="decimal" aria-label="Prezzo mensile nuovo piano"/></td>
              <td data-label="€/anno" className="num"><input form="plan-new" name="yearlyPrice" inputMode="decimal" aria-label="Prezzo annuale nuovo piano"/></td>
              <td data-label="Price mensile"><input form="plan-new" name="stripePriceMonthly" placeholder="price_…" aria-label="Stripe price mensile nuovo piano"/></td>
              <td data-label="Price annuale"><input form="plan-new" name="stripePriceYearly" placeholder="price_…" aria-label="Stripe price annuale nuovo piano"/></td>
              <td data-label="Postazioni" className="num"><input form="plan-new" name="maxStations" inputMode="numeric" placeholder="∞" aria-label="Max postazioni nuovo piano"/></td>
              <td data-label="Staff" className="num"><input form="plan-new" name="maxStaff" inputMode="numeric" placeholder="∞" aria-label="Max staff nuovo piano"/></td>
              <td data-label="Prova gg" className="num"><input form="plan-new" name="trialDays" type="number" min={0} max={365} defaultValue={14} aria-label="Giorni prova nuovo piano"/></td>
              <td data-label="In vendita"><label className="adm-check"><input form="plan-new" type="checkbox" name="active" defaultChecked/> sì</label></td>
              <td><button form="plan-new" className="adm-btn primary">+ Aggiungi</button></td>
            </tr>
          </tbody>
        </table></div>
      </section>
    </div>
  </main>;
}
