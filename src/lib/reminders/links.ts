import { createHmac, timingSafeEqual } from "node:crypto";

/** Link firmati senza login per conferma / annullamento / disiscrizione dal promemoria. */
function secret() {
  const value = process.env.REMINDER_LINK_SECRET || process.env.BETTER_AUTH_SECRET;
  if (!value) throw new Error("BETTER_AUTH_SECRET non configurato.");
  return value;
}

function sign(appointmentId: string) {
  return createHmac("sha256", secret()).update(`reminder:${appointmentId}`).digest("base64url").slice(0, 32);
}

export function reminderToken(appointmentId: string) {
  return `${appointmentId}.${sign(appointmentId)}`;
}

export function verifyReminderToken(token: string): string | null {
  const [id, signature] = token.split(".");
  if (!id || !signature || !/^[0-9a-f-]{36}$/.test(id)) return null;
  const expected = Buffer.from(sign(id)), received = Buffer.from(signature);
  return expected.length === received.length && timingSafeEqual(expected, received) ? id : null;
}

export function appBaseUrl() {
  return (process.env.APP_URL || process.env.BETTER_AUTH_URL || "http://localhost:3000").replace(/\/$/, "");
}

export function reminderLinks(appointmentId: string) {
  const base = appBaseUrl(), token = encodeURIComponent(reminderToken(appointmentId));
  return {
    manage: `${base}/promemoria/${token}`,
    confirm: `${base}/promemoria/${token}?azione=conferma`,
    cancel: `${base}/promemoria/${token}?azione=annulla`,
    // Senza account: pagina firmata che mostra gli orari liberi e invia la richiesta al salone.
    reschedule: `${base}/promemoria/${token}/sposta`,
    unsubscribe: `${base}/promemoria/${token}?azione=disiscrivi`,
  };
}
