import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { db } from "@/db/client";
import { businessMemberships } from "@/db/schema";
import { auth } from "@/lib/auth";
import { listPlans } from "@/lib/billing/service";
import { BUSINESS_TYPES, BUSINESS_TYPE_LABELS } from "@/lib/business-settings";
import { isPlanOnSale, parseSignupIntent, trialPath } from "@/lib/public-plans";
import { startFreeTrial } from "@/app/onboarding/actions";
import { RegisterForm } from "@/app/(auth)/register/register-form";
import { LoginForm } from "@/app/(auth)/login/login-form";
import { SocialAuthButtons } from "@/app/(auth)/social-auth-buttons";

export const metadata: Metadata = { title: "Prova gratis Alpha Prenota · 14 giorni senza carta", description: "Crea il tuo account titolare e prova Alpha Prenota gratis per 14 giorni.", alternates: { canonical: "/prova-gratuita" } };
export const dynamic = "force-dynamic";

export default async function FreeTrialPage({ searchParams }: { searchParams: Promise<{ piano?: string; intervallo?: string }> }) {
  const query = await searchParams;
  const plans = await listPlans(true).catch(() => []);
  const requested = parseSignupIntent(query);
  const plan = requested ? plans.find(item => item.code === requested.plan && isPlanOnSale(item)) : undefined;
  const intent = plan ? requested : null; // piano sconosciuto o non in vendita: si prosegue con la prova normale
  const back = trialPath(intent);
  const session = await auth.api.getSession({ headers: await headers() });
  if (session) {
    const [owner] = await db.select({ id: businessMemberships.businessId }).from(businessMemberships).where(and(eq(businessMemberships.userId, session.user.id), eq(businessMemberships.role, "OWNER"))).limit(1);
    if (owner) redirect(intent ? `/app/abbonamento?${new URLSearchParams({ piano: intent.plan, intervallo: intent.interval })}` : "/app");
  }
  const title = intent && plan ? `Abbonati a ${plan.name}` : "Prova Alpha Prenota gratis per 14 giorni";
  const lead = intent ? "Crea l’account e la tua attività: poi inserisci i dati di fatturazione e completi il pagamento su Stripe." : "Nessuna carta richiesta. Tutte le funzioni, subito. Alla fine della prova scegli tu se abbonarti.";
  return <main className="auth-shell auth-professional trial-shell">
    <section className="auth-card">
      <Link href="/"><Image className="auth-brand-logo" src="/brand/alpha-prenota-logo-v1.png" alt="Alpha Prenota · torna alla presentazione" width={420} height={140} priority/></Link>
      <div className="auth-identity-badge">{intent ? "ABBONAMENTO" : "PROVA GRATUITA"}</div>
      <h1>{title}</h1>
      <p className="muted">{lead}</p>
      {!session ? <>
        <p className="eyebrow">1 · Crea il tuo account titolare</p>
        <SocialAuthButtons appleEnabled={Boolean(process.env.APPLE_CLIENT_ID && process.env.APPLE_CLIENT_SECRET)} callbackURL={back} googleEnabled={Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET)}/>
        <RegisterForm redirectTo={back} showLoginLink={false}/>
        <details className="auth-password-login"><summary>Hai già un account? Accedi</summary><LoginForm redirectTo={back}/></details>
      </> : <>
        <p className="eyebrow">2 · La tua attività</p>
        <form action={startFreeTrial} className="auth-form" data-testid="trial-business-form">
          <label>Nome dell’attività<input name="businessName" required minLength={2} maxLength={100} placeholder="Es. Studio Bellezza Aurora"/></label>
          <label>Tipo di attività<select name="businessType" defaultValue="BEAUTY">{BUSINESS_TYPES.map(type => <option key={type} value={type}>{BUSINESS_TYPE_LABELS[type]}</option>)}</select></label>
          {intent ? <><input type="hidden" name="piano" value={intent.plan}/><input type="hidden" name="intervallo" value={intent.interval}/></> : null}
          <button className="primary-button">{intent ? "Crea l’attività e vai al pagamento" : "Inizia la prova gratuita"}</button>
        </form>
        <p className="muted">Accesso come {session.user.email}.</p>
      </>}
      <p className="auth-secondary-link">Vuoi solo prenotare un appuntamento? <Link href="/account/login">Accesso clienti</Link></p>
    </section>
  </main>;
}
