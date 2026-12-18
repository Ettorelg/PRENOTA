/**
 * Appuntamenti annullati in agenda (incluse le prenotazioni con pagamento online
 * scaduto, che passano a CANCELLED): nascosti di default; se mostrati vengono
 * resi attenuati, dopo/dietro quelli attivi e non contano per conflitti.
 * I NO_SHOW restano sempre visibili.
 */
export const SHOW_CANCELLED_STORAGE_KEY = "agenda.showCancelled";

export function isCancelledEntry(entry: { status: string }) {
  return entry.status === "CANCELLED";
}

/** Filtra gli annullati (se nascosti) e, a parità di orario, mette gli attivi prima. */
export function visibleAgendaEntries<T extends { status: string; startsAt: string }>(
  entries: T[],
  showCancelled: boolean,
): T[] {
  const kept = showCancelled ? entries : entries.filter((entry) => !isCancelledEntry(entry));
  return kept
    .map((entry, index) => ({ entry, index }))
    .sort(
      (left, right) =>
        new Date(left.entry.startsAt).getTime() - new Date(right.entry.startsAt).getTime() ||
        Number(isCancelledEntry(left.entry)) - Number(isCancelledEntry(right.entry)) ||
        left.index - right.index,
    )
    .map(({ entry }) => entry);
}
