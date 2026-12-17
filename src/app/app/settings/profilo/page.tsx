import { sql } from "drizzle-orm";
import { redirect } from "next/navigation";
import { db } from "@/db/client";
import { requireBusinessContext } from "@/lib/business-context";
import { CATEGORY_PROFILES, normalizeCategory } from "@/lib/categories/catalogue";
import { AppNav } from "../../app-nav";
import { applyProfileAction } from "./actions";
import { CategoryChooser, ProfileFields } from "./profile-picker";

export default async function CategoryProfilePage({ searchParams }: { searchParams: Promise<{ categoria?: string; applied?: string }> }) {
  const context = await requireBusinessContext();
  if (context.role !== "OWNER") redirect("/app/agenda");
  const query = await searchParams;
  const selected = normalizeCategory(query.categoria) ?? context.category;
  const existing = ((await db.execute(sql`select name from services where business_id=${context.businessId}`)).rows as { name: string }[]).map(r => r.name);
  const [s, t, m] = (query.applied ?? "").split("-");
  return <main className="dashboard-shell"><AppNav businessName={context.businessName} role={context.role}/>
    <section className="page-heading"><div><p className="eyebrow">Personalizzazione</p><h1>Categoria e profilo attività</h1></div><p className="muted">Scegli la tua categoria: proponiamo servizi, voci della scheda tecnica e funzioni tipiche. Vengono aggiunti solo gli elementi mancanti: nulla di ciò che hai già viene modificato o eliminato.</p></section>
    {query.applied ? <p className="success-message">Profilo applicato: {s} servizi, {t} voci della scheda tecnica e {m} funzioni aggiunti.</p> : null}
    <section className="panel"><h2>Categoria{context.category ? `: ${CATEGORY_PROFILES[context.category].label}` : ""}</h2>
      <CategoryChooser current={selected} hrefFor={c => `/app/settings/profilo?categoria=${c}`}/></section>
    {selected ? <section className="panel"><h2>Applica il profilo «{CATEGORY_PROFILES[selected].label}»</h2>
      <form action={applyProfileAction} className="compact-form stacked">
        <ProfileFields category={selected} availableModules={context.limits.modules} existingServices={existing}/>
        <button className="primary-button">Applica profilo</button>
      </form></section> : <p className="empty-state">Seleziona una categoria per vedere cosa verrà proposto.</p>}
  </main>;
}
