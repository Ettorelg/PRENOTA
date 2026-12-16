import Link from "next/link";

/** Avviso per le sezioni operative ora gestite dall'app Postazione. */
export function StationNotice({ children, owner = true }: { children?: React.ReactNode; owner?: boolean }) {
  return <aside className="station-notice" role="note">
    <span aria-hidden="true">▣</span>
    <div>
      <strong>Le operazioni quotidiane si fanno dall’app Postazione</strong>
      <p>{children ?? "Qui puoi consultare i dati sincronizzati; per inserire o modificare usa la postazione in negozio."}</p>
    </div>
    {owner ? <Link className="ghost-button link-button" href="/app/dispositivi">Vai a Dispositivi</Link> : null}
  </aside>;
}
