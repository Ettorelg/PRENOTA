export type RepeatableService = { price: string | number; durationMinutes: number; repeatPrice: string | number | null; repeatPriceEnabled: boolean; repeatDurationMinutes: number | null };

/** Prezzo e durata di un servizio, applicando prezzo/durata "ripetizione" se il cliente l'ha già completato. */
export function servicePricingFor(service: RepeatableService, hasCompletedBefore: boolean, durationOverride?: number) {
  const duration = durationOverride ?? (hasCompletedBefore && service.repeatDurationMinutes != null ? service.repeatDurationMinutes : service.durationMinutes);
  const price = hasCompletedBefore && service.repeatPriceEnabled && service.repeatPrice != null ? service.repeatPrice : service.price;
  return { durationMinutes: duration, price: String(price) };
}

/** Totale dovuto (servizio + aggiuntivi + articoli) e residuo. */
export function appointmentBalance(input: { price: string | number; extrasTotal?: string | number | null; productsTotal?: string | number | null; amountPaid?: string | number | null }) {
  const total = Number(input.price) + Number(input.extrasTotal || 0) + Number(input.productsTotal || 0);
  const paid = Number(input.amountPaid || 0);
  return { total, paid, balance: Math.max(0, total - paid) };
}

/** Esito di un incasso: nuovo pagato e stato; errore se supera il residuo. */
export function applyPayment(input: { total: number; paid: number; amount: number }): { ok: true; amountPaid: number; status: "PAID" | "PARTIALLY_PAID" } | { ok: false; balance: number } {
  const balance = Math.max(0, input.total - input.paid);
  if (input.amount > balance + 0.001) return { ok: false, balance };
  const amountPaid = input.paid + input.amount;
  return { ok: true, amountPaid, status: amountPaid + 0.001 >= input.total ? "PAID" : "PARTIALLY_PAID" };
}

/** Stato pagamento conservato al completamento (postazione): non segna mai come pagato senza incasso. */
export function preservedPaymentStatus(current: string) {
  return current === "PAID" ? "PAID" : current === "PARTIALLY_PAID" ? "PARTIALLY_PAID" : "UNPAID";
}

const WEEKDAYS: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
/** Giorno della settimana (0 = domenica), data locale e minuti dalla mezzanotte nel fuso indicato. */
export function localParts(instant: Date, timeZone: string) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone, weekday: "short", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(instant).map(p => [p.type, p.value]));
  return { weekday: WEEKDAYS[parts.weekday], date: `${parts.year}-${parts.month}-${parts.day}`, minutes: Number(parts.hour) * 60 + Number(parts.minute) };
}

/** Nuovo giacenza per un movimento di magazzino. RETTIFICA: `quantity` è la giacenza contata. */
export function stockDelta(reason: "CARICO" | "SCARICO" | "VENDITA" | "RETTIFICA", quantity: number, currentStock: number) {
  const delta = reason === "CARICO" ? quantity : reason === "RETTIFICA" ? quantity - currentStock : -quantity;
  return { delta, next: currentStock + delta, valid: currentStock + delta >= 0 };
}
