import { sql } from "drizzle-orm";
import { redirect } from "next/navigation";
import { db } from "@/db/client";
import { requireBusinessContext } from "@/lib/business-context";
import { ensureStationSchema, FISCAL_MODELS, STATION_PERMISSIONS } from "@/lib/stations/schema";
import { AppNav } from "../app-nav";
import { ConfirmSubmitButton } from "../confirm-submit-button";
import { ActivationCodeButton } from "./activation-code-button";
import { deactivateOperator, revokeDevice, saveFiscalSettings, saveOperator } from "./actions";

type Device = { id: string; name: string; platform: string; last_seen_at: Date | null; revoked_at: Date | null; created_at: Date };
type Operator = { id: string; name: string; permissions: string; admin: boolean; staff_member_id: string | null };
type StaffOption = { id: string; name: string };
type Fiscal = { model: string | null; host: string | null; port: number; vat_code: string; verified: boolean };
type Receipt = { created_at: Date; amount: string; outcome: string; document_number: string | null; device: string };

const outcomeLabel: Record<string, string> = { EMITTED: "Emesso", UNCERTAIN: "Esito incerto", FAILED: "Non emesso" };

function OperatorForm({ operator, staff }: { operator?: Operator; staff: StaffOption[] }) {
  const granted: string[] = operator ? JSON.parse(operator.permissions || "[]") : ["agenda.view", "agenda.edit", "agenda.all", "clienti.view"];
  return <form action={saveOperator} className="compact-form stacked">
    {operator ? <input type="hidden" name="id" value={operator.id} /> : null}
    <div className="form-row"><input name="name" defaultValue={operator?.name} placeholder="Nome operatore" required /><input name="pin" inputMode="numeric" pattern="\d{6,12}" placeholder={operator ? "Nuovo PIN (lascia vuoto)" : "PIN 6-12 cifre"} required={!operator} autoComplete="off" /></div>
    <label className="field-label">Collega a membro dello staff <select name="staffMemberId" defaultValue={operator?.staff_member_id ?? ""}><option value="">Nessuno</option>{staff.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
    <p className="muted">Se collegato e senza «Agenda di tutto lo staff», l’operatore modifica solo i propri appuntamenti e le proprie assenze (come l’accesso staff online).</p>
    <div className="button-row" style={{ flexWrap: "wrap" }}>{STATION_PERMISSIONS.map(([id, label]) => <label key={id} className="checkbox-label"><input type="checkbox" name="permissions" value={id} defaultChecked={granted.includes(id)} /> {label}</label>)}<label className="checkbox-label"><input type="checkbox" name="admin" defaultChecked={operator?.admin} /> Amministratore postazione</label></div>
    <button className={operator ? "ghost-button" : "primary-button"}>{operator ? "Salva" : "Aggiungi operatore"}</button>
  </form>;
}

export default async function Page() {
  const c = await requireBusinessContext();
  if (c.role !== "OWNER") redirect("/app/agenda");
  await ensureStationSchema();
  const [devices, operators, fiscalRows, receipts, staffRows] = await Promise.all([
    db.execute(sql`select id, name, platform, last_seen_at, revoked_at, created_at from station_devices where business_id=${c.businessId} order by revoked_at nulls first, created_at desc`),
    db.execute(sql`select id, name, permissions, admin, staff_member_id from station_operators where business_id=${c.businessId} and active order by name`),
    db.execute(sql`select model, host, port, vat_code, verified from station_fiscal_settings where business_id=${c.businessId}`),
    db.execute(sql`select r.created_at, r.amount, r.outcome, r.document_number, d.name as device from fiscal_receipts r join station_devices d on d.id=r.device_id where r.business_id=${c.businessId} order by r.created_at desc limit 20`),
    db.execute(sql`select id, name from staff_members where business_id=${c.businessId} and active order by name`),
  ]);
  const staff = staffRows.rows as StaffOption[];
  const fiscal = fiscalRows.rows[0] as Fiscal | undefined;
  const fmt = (d: Date | null) => d ? new Date(d).toLocaleString("it-IT", { dateStyle: "short", timeStyle: "short", timeZone: c.timezone }) : "mai";
  return <main className="dashboard-shell"><AppNav businessName={c.businessName} role={c.role} />
    <div className="page-heading"><div><p className="eyebrow">Titolare</p><h1>Dispositivi e postazioni</h1><p className="muted">Attiva le postazioni Android, gestisci gli operatori con PIN e collega il registratore telematico.</p></div></div>

    <section className="panel"><h2>Attiva una postazione</h2><p className="muted">Installa l’app «Alpha Prenota Postazione» sul tablet o sul registratore Android, poi inserisci il codice.</p><ActivationCodeButton /></section>

    <section className="panel"><h2>Postazioni</h2>{(devices.rows as Device[]).length ? <div className="data-list">{(devices.rows as Device[]).map(d => <div className="data-row" key={d.id}><div><strong>{d.name}</strong> <span className="muted">· {d.platform} · ultimo contatto {fmt(d.last_seen_at)}</span>{d.revoked_at ? <p className="muted">Revocata il {fmt(d.revoked_at)}</p> : null}</div>{d.revoked_at ? null : <form action={revokeDevice}><input type="hidden" name="id" value={d.id} /><ConfirmSubmitButton className="ghost-button" message={`Revocare la postazione ${d.name}? Dovrà essere riattivata con un nuovo codice.`}>Revoca</ConfirmSubmitButton></form>}</div>)}</div> : <div className="empty-state">Nessuna postazione attivata.</div>}</section>

    <section className="panel"><h2>Operatori postazione</h2><p className="muted">Ogni operatore accede alla postazione con il proprio PIN. I permessi valgono su tutte le postazioni.</p>
      {(operators.rows as Operator[]).map(o => <article className="panel" key={o.id}><div className="data-row"><h3>{o.name}{o.admin ? " · amministratore" : ""}</h3><form action={deactivateOperator}><input type="hidden" name="id" value={o.id} /><ConfirmSubmitButton className="ghost-button" message={`Disattivare ${o.name}?`}>Disattiva</ConfirmSubmitButton></form></div><OperatorForm operator={o} staff={staff} /></article>)}
      <h3>Nuovo operatore</h3><OperatorForm staff={staff} /></section>

    <section className="panel" id="registratore" style={{ scrollMarginTop: 80 }}><h2>Registratore telematico</h2><p className="muted">La postazione emette lo scontrino all’incasso. Segna «verificato» solo dopo una prova riuscita in negozio.</p>
      <form action={saveFiscalSettings} className="compact-form stacked">
        <select name="model" defaultValue={fiscal?.model ?? ""}><option value="">Nessun registratore</option>{FISCAL_MODELS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select>
        <div className="form-row"><input name="host" defaultValue={fiscal?.host ?? ""} placeholder="Indirizzo IP (es. 192.168.1.50)" /><input name="port" type="number" defaultValue={fiscal?.port ?? 80} placeholder="Porta" /><input name="vatCode" defaultValue={fiscal?.vat_code ?? "1"} placeholder="Reparto IVA" /></div>
        <label className="checkbox-label"><input type="checkbox" name="verified" defaultChecked={fiscal?.verified} /> Configurazione verificata (abilita l’emissione)</label>
        <button className="primary-button">Salva registratore</button>
      </form>
      <h3>Ultimi scontrini <a href="/app/scontrini" style={{ fontSize: ".8rem", fontWeight: 600 }}>Vedi tutti →</a></h3>{(receipts.rows as Receipt[]).length ? <div className="data-list">{(receipts.rows as Receipt[]).map((r, i) => <div className="data-row" key={i}><span>{fmt(r.created_at)} · {r.device}</span><span>€ {Number(r.amount).toFixed(2)} · {outcomeLabel[r.outcome] ?? r.outcome}{r.document_number ? ` · n. ${r.document_number}` : ""}</span></div>)}</div> : <div className="empty-state">Nessuno scontrino ancora.</div>}
    </section>
  </main>;
}
