import { runBillingSweep } from "./service";

let started = false;

/** Ogni 30 minuti: avvisi di fine prova e sospensione di prove/periodi di grazia scaduti. */
export function startBillingWorker() {
  if (started || process.env.BILLING_WORKER_DISABLED === "1") return;
  started = true;
  const tick = () => void runBillingSweep().catch(error => console.error("Billing worker", error instanceof Error ? error.message : error));
  setTimeout(tick, 60_000).unref();
  setInterval(tick, 30 * 60_000).unref();
}
