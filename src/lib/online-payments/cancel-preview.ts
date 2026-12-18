import { policyRefundCents } from "./fees";

const eur = (cents: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR" }).format(cents / 100);

export type CancellationPreview = { refundCents: number; message: string };

/**
 * Testo mostrato prima di confermare l'annullamento dal cliente. Usa `policyRefundCents`, la stessa funzione
 * di `refundOnline(mode: "policy")` chiamata da `refundAfterCancellation`, quindi l'importo coincide col rimborso reale.
 */
export function cancellationPreview(input: {
  onlineStatus: string | null; kind: string | null; paidCents: number; refundedCents: number;
  startsAt: Date; now: Date; refundHours: number; paymentsEnabled: boolean;
}): CancellationPreview {
  const plain = { refundCents: 0, message: "Vuoi davvero annullare questo appuntamento?" };
  if (!input.paymentsEnabled) return plain;
  if (input.onlineStatus === "PENDING") return { refundCents: 0, message: "Il pagamento online non è stato completato: nessun addebito, l’orario verrà liberato." };
  if (!["PAID", "PARTIALLY_REFUNDED"].includes(String(input.onlineStatus))) return plain;
  const remaining = Math.max(0, input.paidCents - input.refundedCents);
  if (!remaining) return plain;
  const refund = policyRefundCents({ paidCents: input.paidCents, alreadyRefundedCents: input.refundedCents, startsAt: input.startsAt, now: input.now, hours: input.refundHours });
  if (refund > 0) return { refundCents: refund, message: `Riceverai il rimborso di ${eur(refund)} sulla carta usata per il pagamento.` };
  const what = input.kind === "FULL" ? "L’importo pagato" : "L’acconto";
  return { refundCents: 0, message: `${what} di ${eur(remaining)} non è rimborsabile perché mancano meno di ${input.refundHours} ore all’appuntamento.` };
}
