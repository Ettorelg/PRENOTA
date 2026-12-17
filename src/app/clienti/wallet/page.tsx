import Link from "next/link";
import { customerSummary } from "@/lib/customer-app/summary";
import { day, euro, requireCustomer } from "../session";

export const dynamic = "force-dynamic";

export default async function Wallet() {
  const session = await requireCustomer("/clienti/wallet");
  const data = await customerSummary(session.user.id);
  const empty = !data.fidelity.length && !data.giftCards.length && !data.packages.length;
  return <>
    <header><p className="eyebrow">Fidelity e Wallet</p><h1>Punti, carte e pacchetti</h1></header>
    {empty ? <p className="client-card client-empty">Qui trovi punti fedeltà, gift card, prepagate e pacchetti a sedute dei tuoi saloni.</p> : null}
    {data.fidelity.length ? <section className="client-card" aria-label="Fidelity"><strong>Fidelity Card</strong>
      {data.fidelity.map(f => <Link key={f.slug} href={`/s/${f.slug}`} className="client-row" style={{ color: "inherit" }}><span>{f.businessName}{f.expiresAt ? <><br /><small>Scadenza punti {day(f.expiresAt)}</small></> : null}</span><strong>{f.points} punti</strong></Link>)}
    </section> : null}
    {data.giftCards.length ? <section className="client-card" aria-label="Gift card e prepagate"><strong>Gift card e prepagate</strong>
      {data.giftCards.map(g => <div key={g.code} className="client-row"><span>{g.kind === "GIFT" ? "Gift card" : "Prepagata"} · {g.businessName}<br /><small>Codice {g.code}{g.expiresAt ? ` · scade ${day(g.expiresAt)}` : ""}</small></span><strong>{euro(g.balance)}</strong></div>)}
    </section> : null}
    {data.packages.length ? <section className="client-card" aria-label="Pacchetti"><strong>Pacchetti a sedute</strong>
      {data.packages.map((p, i) => <div key={`${p.slug}-${i}`} className="client-row"><span>{p.name} · {p.businessName}<br /><small>Scade {day(p.expiresAt)}</small></span><strong>{p.remaining}/{p.total}</strong></div>)}
    </section> : null}
  </>;
}
