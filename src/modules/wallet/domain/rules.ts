import { randomInt } from "node:crypto";
/**
 * Regole pure di pacchetti, prepagate e gift card (nessun accesso al DB: testate con vitest).
 *
 * Fiscale (scelta prudente, vedi docs/PACCHETTI_BUONI.md):
 * - gift card e prepagata = buono MULTIUSO (art. 6-ter DPR 633/72): la vendita NON genera scontrino; lo scontrino
 *   si emette quando il buono viene speso per un servizio.
 * - pacchetto di sedute di un servizio determinato = buono MONOUSO (art. 6-bis): IVA all'emissione, quindi scontrino alla
 *   vendita (impostazione predefinita, disattivabile) e nessuno scontrino al consumo della seduta.
 */
export type VoucherKind = "GIFT" | "PREPAID";
export const VOUCHER_METHODS = { GIFT: "GIFT_CARD", PREPAID: "PREPAID" } as const;
export const WALLET_METHODS = ["PACKAGE", "GIFT_CARD", "PREPAID"] as const;

const cents = (value: number | string) => Math.round(Number(value) * 100);

export type VoucherPaymentCheck = {
  active: boolean; balance: number | string; expiresAt: Date | null; now: Date;
  total: number | string; alreadyPaid: number | string; amount: number | string;
};

/**
 * Pagamento con gift card/prepagata: niente conto diviso e niente acconto nello stesso pagamento.
 * Quindi l'importo deve saldare per intero il conto (nessun incasso precedente, nessun residuo) e stare nel saldo della carta.
 * Il saldo della carta può restare positivo (riscatto parziale della carta).
 */
export function voucherPaymentError(input: VoucherPaymentCheck): string | null {
  if (!input.active) return "Carta disattivata.";
  if (input.expiresAt && input.expiresAt.getTime() < input.now.getTime()) return "Carta scaduta.";
  if (cents(input.alreadyPaid) > 0) return "Il conto ha già un acconto: con buono o prepagata si paga solo l'intero conto.";
  const amount = cents(input.amount), total = cents(input.total);
  if (amount <= 0) return "Importo non valido.";
  if (amount !== total) return "Con buono o prepagata non si può dividere il conto: l'importo deve essere l'intero conto.";
  if (amount > cents(input.balance)) return `Saldo carta insufficiente (€ ${(cents(input.balance) / 100).toFixed(2)}).`;
  return null;
}

export function balanceAfter(balance: number | string, amount: number | string) {
  const value = cents(balance) - cents(amount);
  if (value < 0) throw new Error("Saldo negativo");
  return (value / 100).toFixed(2);
}

export type PackageState = { id: string; serviceId: string; sessionsTotal: number; sessionsUsed: number; expiresAt: Date };

export function packageUsableError(pkg: PackageState, serviceId: string, now: Date): string | null {
  if (pkg.serviceId !== serviceId) return "Il pacchetto non copre questo servizio.";
  if (pkg.expiresAt.getTime() < now.getTime()) return "Pacchetto scaduto.";
  if (pkg.sessionsUsed >= pkg.sessionsTotal) return "Sedute del pacchetto esaurite.";
  return null;
}

/** Il pacchetto da usare per un servizio: quello valido che scade prima. */
export function pickPackage<T extends PackageState>(packages: T[], serviceId: string, now: Date): T | undefined {
  return packages.filter(p => packageUsableError(p, serviceId, now) === null).sort((a, b) => a.expiresAt.getTime() - b.expiresAt.getTime())[0];
}

/** Valore di una seduta (prezzo / sedute, arrotondato al centesimo; l'ultima seduta prende il resto). */
export function sessionValue(price: number | string, sessionsTotal: number, sessionsUsed: number) {
  const total = cents(price), base = Math.floor(total / sessionsTotal);
  const value = sessionsUsed === sessionsTotal - 1 ? total - base * (sessionsTotal - 1) : base;
  return (value / 100).toFixed(2);
}

/** Quanto copre la seduta sul conto: il prezzo del servizio principale, mai oltre il residuo. */
export function packageCoverage(servicePrice: number | string, residual: number | string) {
  return (Math.max(0, Math.min(cents(servicePrice), cents(residual))) / 100).toFixed(2);
}

/**
 * Codice gift card leggibile (senza 0/O/1/I), es. "GC-7KQ4-M2XP-9HDA": 12 simboli su 32 = 60 bit da CSPRNG
 * (crypto.randomInt). Le ricerche fallite sono comunque limitate per dispositivo (vedi operations.ts).
 */
export function giftCardCode(random: (n: number) => number = n => randomInt(n)) {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const block = () => Array.from({ length: 4 }, () => alphabet[random(alphabet.length)]).join("");
  return `GC-${block()}-${block()}-${block()}`;
}

export const normalizeCode = (code: string) => code.trim().toUpperCase().replace(/\s+/g, "");

export function addDays(date: Date, days: number) { return new Date(date.getTime() + days * 86_400_000); }

/** Durata totale di un appuntamento con servizi aggiuntivi in sequenza (gli aggiuntivi "in parallelo" non aggiungono tempo). */
export function totalDuration(main: number, extras: { durationMinutes: number; addsDuration?: boolean }[]) {
  return main + extras.filter(e => e.addsDuration !== false).reduce((sum, e) => sum + e.durationMinutes, 0);
}
