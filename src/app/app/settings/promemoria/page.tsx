import { sql } from "drizzle-orm";
import Link from "next/link";
import { redirect } from "next/navigation";
import { db } from "@/db/client";
import { requireBusinessContext } from "@/lib/business-context";
import { channelAvailability } from "@/lib/reminders/channels";
import { ensureReminderSchema } from "@/lib/reminders/schema";
import { getReminderSettings } from "@/lib/reminders/settings";
import { AppNav } from "../../app-nav";
import { saveReminderSettingsAction } from "./actions";

export const dynamic = "force-dynamic";

const CHANNEL_INFO = {
  EMAIL: ["Email", "Inviata con Resend ai clienti che hanno un indirizzo email.", "Email non configurata dall’amministratore (RESEND_API_KEY / RESEND_FROM_EMAIL)."],
  PUSH: ["Notifica sull’app del salone", "Arriva ai clienti che hanno installato l’app e attivato le notifiche.", "Notifiche push non configurate sul server (chiavi VAPID)."],
  WHATSAPP: ["WhatsApp", "Usa il numero WhatsApp Business collegato e il messaggio approvato “promemoria_prenotazione”.", "Collega WhatsApp Business e attiva le notifiche WhatsApp in Account e funzioni."],
  SMS: ["SMS", "", "Non ancora disponibile: nessun fornitore SMS collegato."],
} as const;
const STATUS_LABEL: Record<string, string> = { SENT: "Inviato", FAILED: "Non riuscito", ERROR: "Esito incerto", SENDING: "In invio" };

export default async function ReminderSettingsPage({ searchParams }: { searchParams: Promise<{ saved?: string }> }) {
  const context = await requireBusinessContext();
  if (context.role !== "OWNER") redirect("/app/agenda");
  const { saved } = await searchParams;
  const settings = await getReminderSettings(context.businessId);
  const available = await channelAvailability(context.businessId);
  await ensureReminderSchema();
  const log = (await db.execute(sql`select l.kind, l.channel, l.status, l.detail, coalesce(l.sent_at, l.created_at) as at, a.starts_at, a.timezone, c.name as customer from reminder_log l join appointments a on a.id = l.appointment_id join customer_relations c on c.id = a.customer_relation_id where l.business_id = ${context.businessId} order by l.created_at desc limit 15`)).rows as Array<{ kind: string; channel: keyof typeof CHANNEL_INFO; status: string; detail: string | null; at: Date | string; starts_at: Date | string; timezone: string; customer: string }>;
  const fmt = (value: Date | string, tz: string) => new Date(value).toLocaleString("it-IT", { dateStyle: "short", timeStyle: "short", timeZone: tz });
  return <main className="dashboard-shell"><AppNav businessName={context.businessName} role={context.role}/>
    <section className="page-heading"><div><p className="eyebrow">Clienti</p><h1>Promemoria appuntamenti</h1></div><p className="muted">Ricorda automaticamente l’appuntamento ai clienti, con i link per confermare, spostare o annullare.</p></section>
    {saved ? <p className="success-message">Impostazioni salvate.</p> : null}
    <section className="panel"><form action={saveReminderSettingsAction} className="compact-form stacked">
      <label className="checkbox-row"><input type="checkbox" name="enabled" defaultChecked={settings.enabled}/> <strong>Invia promemoria automatici</strong></label>
      <fieldset className="compact-form stacked"><legend>Quando</legend>
        <label className="checkbox-row"><input type="radio" name="mode" value="HOURS_BEFORE" defaultChecked={settings.mode === "HOURS_BEFORE"}/> Ore prima dell’appuntamento: <input type="number" name="hoursBefore" min={3} max={72} defaultValue={settings.hoursBefore} style={{ width: 80 }}/></label>
        <label className="checkbox-row"><input type="radio" name="mode" value="DAY_BEFORE_AT" defaultChecked={settings.mode === "DAY_BEFORE_AT"}/> Il giorno prima alle ore <input type="time" name="dayBeforeTime" defaultValue={settings.dayBeforeTime} style={{ width: 120 }}/></label>
        <label className="checkbox-row"><input type="checkbox" name="shortEnabled" defaultChecked={settings.shortEnabled}/> Secondo promemoria poco prima: <input type="number" name="shortHoursBefore" min={1} max={6} defaultValue={settings.shortHoursBefore} style={{ width: 70 }}/> ore prima</label>
        <p className="muted">Orari nel fuso dell’attività ({context.timezone}). Non si inviano promemoria per appuntamenti prenotati dopo l’orario del promemoria, annullati, già passati o a clienti che li hanno disattivati.</p>
      </fieldset>
      <fieldset className="compact-form stacked"><legend>Canali</legend>
        {(Object.keys(CHANNEL_INFO) as Array<keyof typeof CHANNEL_INFO>).map(channel => <div key={channel}>
          <label className="checkbox-row"><input type="checkbox" name={`channel_${channel}`} defaultChecked={settings.channels[channel] && available[channel]} disabled={!available[channel]}/>{!available[channel] && settings.channels[channel] && channel !== "SMS" ? <input type="hidden" name={`channel_${channel}`} value="on"/> : null} {CHANNEL_INFO[channel][0]} {available[channel] ? null : <em className="muted">(non disponibile)</em>}</label>
          <p className="muted" style={{ margin: "0 0 6px 26px" }}>{available[channel] ? CHANNEL_INFO[channel][1] : CHANNEL_INFO[channel][2]}</p>
        </div>)}
      </fieldset>
      <button className="primary-button">Salva promemoria</button>
    </form></section>
    <section className="panel"><h2>Ultimi promemoria</h2>{log.length ? <ul className="dash-list">{log.map((item, index) => <li key={index}><span>{item.customer} · {CHANNEL_INFO[item.channel]?.[0] ?? item.channel}{item.kind === "SHORT" ? " (breve)" : ""}<small>Appuntamento {fmt(item.starts_at, item.timezone)}{item.detail ? ` · ${item.detail}` : ""}</small></span><em>{STATUS_LABEL[item.status] ?? item.status} · {fmt(item.at, item.timezone)}</em></li>)}</ul> : <p className="muted">Nessun promemoria inviato finora.</p>}</section>
    <p><Link href="/app/settings">← Account e funzioni</Link></p>
  </main>;
}
