"use client";

import Link from "next/link";
import { useMemo, useState, type ReactNode } from "react";
import { ConfirmSubmitButton } from "@/app/app/confirm-submit-button";
import { badgeOf, licenceOfRow, type AdminBusinessRow, type LicenceBadge } from "@/lib/admin/kpis";
import { assignPlan, deleteLicense, setComplimentaryLicence, setLicenseStatus, setOnlineCommission } from "./licenses/actions";

type PlanOption = { id: string; name: string; maxStations: number | null; maxStaff: number | null };
type SortKey = "name" | "plan" | "status" | "renewal" | "stations" | "staff" | "appointments" | "activity" | "created";

export const BADGE_LABELS: Record<LicenceBadge, string> = { paid: "Attivo", trial: "In prova", grace: "Pagamento in ritardo", free: "Omaggio/legacy", suspended: "Sospeso" };
const PAGE = 25;
const day = (value: string | null) => value ? new Date(value).toLocaleDateString("it-IT", { timeZone: "Europe/Rome", day: "2-digit", month: "2-digit", year: "2-digit" }) : "—";
function ago(value: string | null, now: number) {
  if (!value) return "—";
  const minutes = Math.round((now - new Date(value).getTime()) / 60000);
  if (minutes < 60) return `${Math.max(minutes, 0)} min fa`;
  if (minutes < 1440) return `${Math.round(minutes / 60)} h fa`;
  const days = Math.round(minutes / 1440);
  return days < 60 ? `${days} gg fa` : day(value);
}

/** Campi nascosti comuni alle azioni della dashboard. */
function Hidden({ id, extra }: { id: string; extra?: Record<string, string> }) {
  return <><input type="hidden" name="businessId" value={id}/><input type="hidden" name="returnTo" value="/admin"/>{Object.entries(extra ?? {}).map(([k, v]) => <input key={k} type="hidden" name={k} value={v}/>)}</>;
}

function QuickActions({ row, suspended }: { row: AdminBusinessRow; suspended: boolean }) {
  const manual = row.adminOverride === "SUSPENDED";
  return <>
    <form action={setComplimentaryLicence}><Hidden id={row.id} extra={{ mode: "comped" }}/><ConfirmSubmitButton className="adm-menu-item" message={`Concedere una licenza omaggio (senza limiti) a ${row.name}?`}>Concedi omaggio</ConfirmSubmitButton></form>
    <form action={setComplimentaryLicence}><Hidden id={row.id} extra={{ mode: "trial", days: "14" }}/><ConfirmSubmitButton className="adm-menu-item" message={`Avviare una nuova prova di 14 giorni per ${row.name}?`}>Avvia prova 14 gg</ConfirmSubmitButton></form>
    <form action={setLicenseStatus}><Hidden id={row.id} extra={{ active: String(manual) }}/>{manual
      ? <button className="adm-menu-item">Riattiva (togli sospensione)</button>
      : <ConfirmSubmitButton className="adm-menu-item danger" message={`Sospendere ${row.name}? Titolare e staff non potranno più usare il gestionale.`}>{suspended ? "Sospendi manualmente" : "Sospendi"}</ConfirmSubmitButton>}</form>
    <a className="adm-menu-item" href={`/s/${row.slug}`} target="_blank" rel="noreferrer">Pagina pubblica ↗</a>
    {row.stripeCustomerId ? <a className="adm-menu-item" href={`https://dashboard.stripe.com/customers/${row.stripeCustomerId}`} target="_blank" rel="noreferrer">Cliente Stripe ↗</a> : null}
  </>;
}

function Drawer({ row, plans, categoryLabel, onClose, now }: { row: AdminBusinessRow; plans: PlanOption[]; categoryLabel: string; onClose: () => void; now: number }) {
  const state = licenceOfRow(row, new Date(now));
  const badge = badgeOf(state);
  const plan = plans.find(p => p.id === row.planId);
  const info: [string, ReactNode][] = [
    ["Titolare", row.owners ?? "Non assegnato"], ["Categoria", categoryLabel], ["Slug", row.slug],
    ["Abbonamento", `${row.status ?? "nessuno"}${row.billingInterval ? ` · ${row.billingInterval === "year" ? "annuale" : "mensile"}` : ""}${row.cancelAtPeriodEnd ? " · disdetto" : ""}`],
    ["Piano", plan?.name ?? "Nessuno (senza limiti)"], ["Fine prova", day(row.trialEndsAt)], ["Rinnovo", day(row.currentPeriodEnd)],
    ["In ritardo dal", day(row.pastDueSince)], ["Postazioni", `${row.stationsActive} online / ${row.stationsTotal} attive${plan?.maxStations != null ? ` (max ${plan.maxStations})` : ""}`],
    ["Staff", `${row.staff}${plan?.maxStaff != null ? ` / ${plan.maxStaff}` : ""}`], ["Appuntamenti 30 gg", row.appointments30], ["Ultima attività", ago(row.lastActivity, now)], ["Creato il", day(row.createdAt)],
    ["Stripe", row.stripeCustomerId ? <a href={`https://dashboard.stripe.com/customers/${row.stripeCustomerId}`} target="_blank" rel="noreferrer">{row.stripeCustomerId} ↗</a> : "—"],
  ];
  return <div className="adm-drawer-backdrop" onClick={onClose}>
    <aside className="adm-drawer" role="dialog" aria-label={`Dettaglio ${row.name}`} onClick={event => event.stopPropagation()} data-testid="admin-drawer">
      <header><div><h2>{row.name}</h2><span className={`adm-badge ${badge}`}>{BADGE_LABELS[badge]}{state.active && state.kind === "trial" ? ` · ${state.daysLeft} gg` : ""}</span></div><button className="adm-icon-button" onClick={onClose} aria-label="Chiudi">×</button></header>
      <dl className="adm-dl">{info.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      <section className="adm-drawer-actions">
        <h3>Licenza</h3>
        <div className="adm-action-grid"><QuickActions row={row} suspended={!state.active}/></div>
        <form action={setComplimentaryLicence} className="adm-inline-form"><Hidden id={row.id} extra={{ mode: "trial" }}/><label>Prova personalizzata<input name="days" type="number" min={1} max={365} defaultValue={30}/></label><ConfirmSubmitButton className="adm-btn" message={`Avviare una nuova prova per ${row.name}?`}>Avvia</ConfirmSubmitButton></form>
        <form action={assignPlan} className="adm-inline-form"><Hidden id={row.id}/><label>Piano (limiti)<select name="planId" defaultValue={row.planId ?? ""}><option value="">Nessun piano (senza limiti)</option>{plans.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label><button className="adm-btn">Assegna</button></form>
        <h3>Pagamenti online clienti</h3>
        <p className="adm-hint">Stripe Connect: {row.connectAccountId ? `${row.connectAccountId} · ${row.connectStatus ?? "stato sconosciuto"}` : "non collegato"}</p>
        <form action={setOnlineCommission} className="adm-inline-form" data-testid="admin-commission-form"><Hidden id={row.id} extra={{ currentBps: String(row.commissionBps ?? 500) }}/><label>Commissione % (min 1,5)<input name="percent" inputMode="decimal" defaultValue={((row.commissionBps ?? 500) / 100).toFixed(2).replace(/\.?0+$/, "").replace(".", ",")}/></label><ConfirmSubmitButton className="adm-btn" message={`Cambiare la commissione sui pagamenti online di ${row.name}? Vale per i nuovi pagamenti.`}>Salva</ConfirmSubmitButton></form>
        <p className="adm-hint">Omaggio e prova non modificano un abbonamento Stripe attivo: annullalo prima dal Dashboard Stripe.</p>
        <div className="adm-drawer-footer">
          <Link className="adm-btn" href={`/admin/licenses/${row.id}`}>Scheda completa</Link>
          <form action={deleteLicense}><Hidden id={row.id}/><ConfirmSubmitButton className="adm-btn danger" message={`Cancellare DEFINITIVAMENTE ${row.name} e tutti i suoi dati (staff, clienti, appuntamenti)?`}>Elimina salone</ConfirmSubmitButton></form>
        </div>
      </section>
    </aside>
  </div>;
}

export function BusinessTable({ rows, plans, categories, now }: { rows: AdminBusinessRow[]; plans: PlanOption[]; categories: Record<string, string>; now: number }) {
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<"" | LicenceBadge>("");
  const [plan, setPlan] = useState("");
  const [category, setCategory] = useState("");
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: "name", desc: false });
  const [page, setPage] = useState(0);
  const [openId, setOpenId] = useState<string | null>(null);
  const planById = useMemo(() => new Map(plans.map(p => [p.id, p])), [plans]);

  const enriched = useMemo(() => rows.map(row => { const state = licenceOfRow(row, new Date(now)); return { row, state, badge: badgeOf(state) }; }), [rows, now]);
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const value = (e: (typeof enriched)[number]): string | number => {
      const r = e.row;
      switch (sort.key) {
        case "name": return r.name.toLowerCase();
        case "plan": return planById.get(r.planId ?? "")?.name ?? "";
        case "status": return e.badge;
        case "renewal": return Date.parse(r.trialEndsAt && e.badge === "trial" ? r.trialEndsAt : r.currentPeriodEnd ?? "") || 0;
        case "stations": return r.stationsActive * 1000 + r.stationsTotal;
        case "staff": return r.staff;
        case "appointments": return r.appointments30;
        case "activity": return Date.parse(r.lastActivity ?? "") || 0;
        case "created": return Date.parse(r.createdAt) || 0;
      }
    };
    return enriched
      .filter(e => !status || e.badge === status)
      .filter(e => !plan || (plan === "none" ? !e.row.planId : e.row.planId === plan))
      .filter(e => !category || e.row.businessType === category)
      .filter(e => !q || [e.row.name, e.row.slug, e.row.owners ?? "", e.row.stripeCustomerId ?? ""].some(v => v.toLowerCase().includes(q)))
      .sort((a, b) => { const x = value(a), y = value(b); const c = x < y ? -1 : x > y ? 1 : 0; return sort.desc ? -c : c; });
  }, [enriched, query, status, plan, category, sort, planById]);

  const pages = Math.max(1, Math.ceil(filtered.length / PAGE));
  const current = Math.min(page, pages - 1);
  const visible = filtered.slice(current * PAGE, current * PAGE + PAGE);
  const open = openId ? rows.find(r => r.id === openId) : undefined;
  const reset = (fn: () => void) => { fn(); setPage(0); };
  const header = (key: SortKey, label: string, className = "") => <th className={className} aria-sort={sort.key === key ? (sort.desc ? "descending" : "ascending") : "none"}>
    <button type="button" onClick={() => setSort(s => ({ key, desc: s.key === key ? !s.desc : key !== "name" && key !== "plan" && key !== "status" }))}>{label}{sort.key === key ? (sort.desc ? " ▾" : " ▴") : ""}</button></th>;

  return <section className="adm-card adm-table-card" data-testid="admin-businesses">
    <div className="adm-toolbar">
      <h2>Saloni <small>{filtered.length}/{rows.length}</small></h2>
      <input type="search" placeholder="Cerca nome, slug, email, cus_…" value={query} onChange={e => reset(() => setQuery(e.target.value))} aria-label="Cerca saloni"/>
      <select value={status} onChange={e => reset(() => setStatus(e.target.value as LicenceBadge | ""))} aria-label="Filtra per stato"><option value="">Tutti gli stati</option>{(Object.keys(BADGE_LABELS) as LicenceBadge[]).map(k => <option key={k} value={k}>{BADGE_LABELS[k]}</option>)}</select>
      <select value={plan} onChange={e => reset(() => setPlan(e.target.value))} aria-label="Filtra per piano"><option value="">Tutti i piani</option><option value="none">Senza piano</option>{plans.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
      <select value={category} onChange={e => reset(() => setCategory(e.target.value))} aria-label="Filtra per categoria"><option value="">Tutte le categorie</option>{Object.entries(categories).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
    </div>
    <div className="adm-table-wrap">
      <table className="adm-table adm-businesses-table">
        <thead><tr>{header("name", "Salone")}<th>Titolare</th>{header("plan", "Piano")}{header("status", "Stato")}{header("renewal", "Prova/rinnovo")}{header("stations", "Postaz.", "num")}{header("staff", "Staff", "num")}{header("appointments", "App. 30gg", "num")}{header("activity", "Attività")}<th>Stripe</th><th aria-label="Azioni"/></tr></thead>
        <tbody>{visible.map(({ row, state, badge }) => {
          const p = planById.get(row.planId ?? "");
          const renewal = badge === "trial" ? `fine ${day(row.trialEndsAt)}` : row.currentPeriodEnd ? `${row.cancelAtPeriodEnd ? "scade" : "rinnovo"} ${day(row.currentPeriodEnd)}` : "—";
          const overLimit = p?.maxStations != null && row.stationsTotal > p.maxStations;
          return <tr key={row.id} onClick={() => setOpenId(row.id)} data-testid={`admin-row-${row.slug}`}>
            <td data-label="Salone"><strong>{row.name}</strong><small>{row.slug} · {categories[row.businessType] ?? row.businessType}</small></td>
            <td data-label="Titolare" className="adm-ellipsis" title={row.owners ?? ""}>{row.owners ?? <em>—</em>}</td>
            <td data-label="Piano">{p?.name ?? <em>—</em>}</td>
            <td data-label="Stato"><span className={`adm-badge ${badge}`}>{BADGE_LABELS[badge]}{state.active && state.kind === "trial" ? ` ${state.daysLeft}gg` : ""}</span></td>
            <td data-label="Prova/rinnovo">{renewal}</td>
            <td data-label="Postazioni" className={`num${overLimit ? " warn" : ""}`}>{row.stationsActive}/{p?.maxStations ?? (row.stationsTotal || "∞")}</td>
            <td data-label="Staff" className="num">{row.staff}</td>
            <td data-label="App. 30gg" className="num">{row.appointments30}</td>
            <td data-label="Attività">{ago(row.lastActivity, now)}</td>
            <td data-label="Stripe">{row.stripeSubscriptionId ? <span className="adm-dot ok" title={row.stripeSubscriptionId}>sub</span> : row.stripeCustomerId ? <span className="adm-dot" title={row.stripeCustomerId}>cliente</span> : <em>—</em>}{row.connectAccountId ? <span className={`adm-dot${row.connectStatus === "active" ? " ok" : ""}`} title={`Pagamenti online ${row.connectAccountId} · ${row.connectStatus ?? "?"}`}>pay</span> : null}</td>
            <td className="adm-row-menu" onClick={e => e.stopPropagation()}>
              <details className="adm-menu"><summary aria-label={`Azioni ${row.name}`}>⋯</summary><div className="adm-menu-pop">
                <button type="button" className="adm-menu-item" onClick={() => setOpenId(row.id)}>Apri dettaglio</button>
                <QuickActions row={row} suspended={!state.active}/>
              </div></details>
            </td>
          </tr>;
        })}
        {visible.length === 0 ? <tr className="adm-empty"><td colSpan={11}>Nessun salone corrisponde ai filtri.</td></tr> : null}</tbody>
      </table>
    </div>
    {pages > 1 ? <div className="adm-pager"><button className="adm-btn" disabled={current === 0} onClick={() => setPage(current - 1)}>‹</button><span>Pagina {current + 1} di {pages}</span><button className="adm-btn" disabled={current >= pages - 1} onClick={() => setPage(current + 1)}>›</button></div> : null}
    {open ? <Drawer row={open} plans={plans} categoryLabel={categories[open.businessType] ?? open.businessType} onClose={() => setOpenId(null)} now={now}/> : null}
  </section>;
}
