/** Limite per indirizzo email su accesso con password e invio codici: indipendente dall'IP, che il client può falsificare. */
const WINDOW_MS = 15 * 60 * 1000;
const LIMITS: Record<string, number> = { "/sign-in/email": 10, "/email-otp/send-verification-otp": 5 };
const hits = new Map<string, number[]>();

export function emailLimitExceeded(path: string, email: unknown, now = Date.now()): boolean {
  const max = LIMITS[path];
  if (!max || typeof email !== "string" || !email.trim()) return false;
  const key = `${path}|${email.trim().toLowerCase()}`;
  const recent = (hits.get(key) ?? []).filter(time => now - time < WINDOW_MS);
  if (recent.length >= max) { hits.set(key, recent); return true; }
  recent.push(now);
  hits.set(key, recent);
  if (hits.size > 50_000) for (const [k, times] of hits) if (!times.some(time => now - time < WINDOW_MS)) hits.delete(k);
  return false;
}
