const appUrl = () => process.env.APP_URL ?? process.env.BETTER_AUTH_URL ?? "https://prenota.alphasystemsrl.it";

/** Email di accesso senza password: codice a 6 cifre + link che lo inserisce da solo. */
export async function sendLoginCodeEmail(email: string, otp: string) {
  const apiKey = process.env.RESEND_API_KEY, from = process.env.RESEND_FROM_EMAIL;
  if (!apiKey || !from) throw new Error("Invio email non configurato (RESEND_API_KEY / RESEND_FROM_EMAIL).");
  const link = `${appUrl()}/account/accesso?email=${encodeURIComponent(email)}&code=${otp}`;
  const html = `<div style="font-family:system-ui,sans-serif;max-width:480px;margin:auto;color:#2b2320">
<h2>Il tuo codice di accesso</h2>
<p>Inserisci questo codice nella pagina di prenotazione o nell'app:</p>
<p style="font-size:34px;font-weight:700;letter-spacing:8px;background:#f5f6f8;padding:16px;text-align:center;border-radius:12px">${otp}</p>
<p>Oppure accedi con un tocco:</p>
<p><a href="${link}" style="display:inline-block;background:#6f5145;color:#fff;padding:12px 22px;border-radius:10px;text-decoration:none;font-weight:600">Accedi ad Alpha Prenota</a></p>
<p style="color:#777;font-size:13px">Il codice scade tra 15 minuti. Se non hai richiesto l'accesso ignora questa email.</p></div>`;
  const response = await fetch("https://api.resend.com/emails", { method: "POST", headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" }, body: JSON.stringify({ from, to: email, subject: `Codice di accesso: ${otp}`, html, text: `Codice di accesso: ${otp}\n${link}` }) });
  if (!response.ok) throw new Error(`Invio email non riuscito (${response.status})`);
}
