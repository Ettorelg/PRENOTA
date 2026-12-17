/** Pagato e stato pagamento dopo lo storno di `amount`. */
export function reversalOutcome(input: { status: string; amountPaid: number; amount: number }) {
  const amountPaid = Math.max(0, Math.round((input.amountPaid - input.amount) * 100) / 100);
  const paymentStatus = amountPaid > 0.004 ? "PARTIALLY_PAID" : input.status === "COMPLETED" ? "UNPAID" : "NOT_DUE";
  return { amountPaid, paymentStatus };
}
