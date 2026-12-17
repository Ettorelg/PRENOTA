import { releaseExpiredHolds } from "./payments";

let started = false;

/** Ogni 5 minuti: prenotazioni con pagamento online scaduto → rilettura Stripe, poi slot liberato. */
export function startOnlinePaymentWorker() {
  if (started || process.env.ONLINE_PAYMENT_WORKER_DISABLED === "1") return;
  started = true;
  const tick = () => void releaseExpiredHolds().catch(error => console.error("Online payment worker", error instanceof Error ? error.message : error));
  setTimeout(tick, 90_000).unref();
  setInterval(tick, 5 * 60_000).unref();
}
