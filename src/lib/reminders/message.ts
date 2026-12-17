import type { ReminderKind } from "./schedule";

export type ReminderMessageInput = {
  kind: ReminderKind;
  customerName: string;
  businessName: string;
  businessAddress: string | null;
  businessPhone: string | null;
  serviceName: string;
  staffName: string;
  startsAt: Date;
  timezone: string;
  links: { confirm: string; cancel: string; reschedule: string; unsubscribe: string; manage: string };
  status: string;
};

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" })[c] ?? c);

export function formatWhen(startsAt: Date, timezone: string) {
  return startsAt.toLocaleString("it-IT", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", timeZone: timezone });
}

export function buildReminderEmail(input: ReminderMessageInput) {
  const when = formatWhen(input.startsAt, input.timezone);
  const subject = input.kind === "SHORT" ? `Tra poco da ${input.businessName}: ${input.serviceName}` : `Promemoria appuntamento · ${input.businessName}`;
  const confirmed = input.status === "CONFIRMED";
  const rows: Array<[string, string]> = [["Servizio", input.serviceName], ["Quando", when], ["Con", input.staffName], ...(input.businessAddress ? [["Dove", input.businessAddress] as [string, string]] : []), ...(input.businessPhone ? [["Telefono", input.businessPhone] as [string, string]] : [])];
  const button = (href: string, label: string, primary = false) => `<a href="${escapeHtml(href)}" style="display:inline-block;margin:4px 6px 4px 0;padding:10px 16px;border-radius:8px;text-decoration:none;${primary ? "background:#111;color:#fff" : "border:1px solid #bbb;color:#111"}">${label}</a>`;
  const html = `<div style="font-family:Arial,sans-serif;line-height:1.5;color:#111;max-width:560px">
<p>Ciao ${escapeHtml(input.customerName)},</p>
<p>ti ricordiamo il tuo appuntamento presso <strong>${escapeHtml(input.businessName)}</strong>.</p>
<table style="border-collapse:collapse">${rows.map(([k, v]) => `<tr><td style="padding:2px 12px 2px 0;color:#666">${k}</td><td style="padding:2px 0"><strong>${escapeHtml(v)}</strong></td></tr>`).join("")}</table>
<p style="margin-top:16px">${confirmed ? "" : button(input.links.confirm, "Confermo, ci sarò", true)}${button(input.links.reschedule, "Chiedi di spostarlo")}${button(input.links.cancel, "Annulla")}</p>
<p style="font-size:12px;color:#888;margin-top:24px">Non vuoi più ricevere promemoria da ${escapeHtml(input.businessName)}? <a href="${escapeHtml(input.links.unsubscribe)}" style="color:#888">Disattiva i promemoria</a>.</p>
</div>`;
  const text = [`Ciao ${input.customerName},`, `ti ricordiamo il tuo appuntamento presso ${input.businessName}.`, ...rows.map(([k, v]) => `${k}: ${v}`), "", ...(confirmed ? [] : [`Conferma: ${input.links.confirm}`]), `Sposta: ${input.links.reschedule}`, `Annulla: ${input.links.cancel}`, "", `Disattiva i promemoria: ${input.links.unsubscribe}`].join("\n");
  return { subject, html, text };
}

export function buildReminderShortText(input: ReminderMessageInput) {
  return `${input.businessName} · ${input.serviceName} · ${formatWhen(input.startsAt, input.timezone)} con ${input.staffName}`;
}
