import { eq } from "drizzle-orm";
import { headers } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { db } from "@/db/client";
import { businessMemberships, businesses } from "@/db/schema";
import { auth } from "@/lib/auth";
import { LogoutButton } from "../app/logout-button";

/** Licenza sospesa: dashboard e app Staff bloccate; il titolare vede l'avviso con le indicazioni. */
export default async function SuspendedPage() {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) redirect("/login");
  const [membership] = await db.select({ name: businesses.name, active: businesses.active, role: businessMemberships.role })
    .from(businessMemberships).innerJoin(businesses, eq(businesses.id, businessMemberships.businessId))
    .where(eq(businessMemberships.userId, session.user.id)).limit(1);
  if (!membership) redirect("/onboarding");
  if (membership.active) redirect("/app");
  const owner = membership.role === "OWNER";
  return <main className="customer-shell">
    <header className="app-header"><div><p className="eyebrow">Alpha Prenota</p><strong>{membership.name}</strong></div><LogoutButton/></header>
    <section className="panel">
      <h1>Licenza sospesa</h1>
      {owner
        ? <><p>La licenza di <strong>{membership.name}</strong> è sospesa: dashboard, app Staff, postazioni e prenotazioni online sono temporaneamente bloccate. I dati restano conservati.</p><p><Link className="primary-button link-button" href="/app/abbonamento">Riattiva dalla pagina Abbonamento</Link></p><p className="muted">Per una sospensione decisa dall’amministrazione contatta l’assistenza Alpha Prenota.</p></>
        : <p>L’accesso all’area di lavoro di {membership.name} non è al momento disponibile. Rivolgiti al titolare.</p>}
      <p><Link href="/account">Vai alla tua area clienti</Link></p>
    </section>
  </main>;
}
