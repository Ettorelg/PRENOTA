import { MODULE_LABELS, type BusinessModule } from "@/lib/business-settings";
import { BUSINESS_CATEGORIES, CATEGORY_PROFILES, type BusinessCategory } from "@/lib/categories/catalogue";

/** Scelta della categoria (link) — usata da onboarding e impostazioni. */
export function CategoryChooser({ current, hrefFor }: { current: BusinessCategory | null; hrefFor: (c: BusinessCategory) => string }) {
  return <div className="category-grid">{BUSINESS_CATEGORIES.map(c => {
    const p = CATEGORY_PROFILES[c];
    return <a key={c} href={hrefFor(c)} className={`category-card${current === c ? " selected" : ""}`} style={{ borderColor: current === c ? p.color : undefined }} data-category={c}>
      <span className="category-emoji" aria-hidden>{p.emoji}</span><strong>{p.label}</strong><small className="muted">{p.booking.intro}</small>
    </a>;
  })}</div>;
}

/** Elementi del profilo con caselle (tutte selezionate): servizi, voci della scheda tecnica, funzioni. */
export function ProfileFields({ category, availableModules, existingServices = [] }: { category: BusinessCategory; availableModules: readonly BusinessModule[]; existingServices?: string[] }) {
  const p = CATEGORY_PROFILES[category];
  const existing = new Set(existingServices.map(n => n.toLowerCase()));
  const groups = [...new Set(p.services.map(s => s.category))];
  return <>
    <input type="hidden" name="category" value={category}/>
    <fieldset className="compact-form stacked"><legend>{p.vocabulary.services ?? "Servizi"} suggeriti <small className="muted">(prezzi e durate modificabili dopo)</small></legend>
      {groups.map(g => <div key={g}><p className="eyebrow">{g}</p>{p.services.filter(s => s.category === g).map(s => {
        const has = existing.has(s.name.toLowerCase());
        return <label className="checkbox-row" key={s.key}><input type="checkbox" name={`svc_${s.key}`} defaultChecked={!has} disabled={has}/><span>{s.name} · {s.durationMinutes} min · {s.price.toLocaleString("it-IT", { style: "currency", currency: "EUR" })}{s.requiresConsent ? <small className="muted"> · consenso firmato</small> : null}{has ? <small className="muted"> · già presente</small> : null}</span></label>;
      })}</div>)}
    </fieldset>
    <fieldset className="compact-form stacked"><legend>Voci della scheda tecnica</legend>
      {p.techTypes.map((t, i) => <label className="checkbox-row" key={t}><input type="checkbox" name={`tech_${i}`} defaultChecked/>{t}</label>)}
    </fieldset>
    <fieldset className="compact-form stacked"><legend>Funzioni da attivare</legend>
      {p.modules.map(m => <label className="checkbox-row" key={m}><input type="checkbox" name={`module_${m}`} defaultChecked={availableModules.includes(m)} disabled={!availableModules.includes(m)}/>{MODULE_LABELS[m]}{availableModules.includes(m) ? null : <small className="muted"> · non incluso nel piano</small>}</label>)}
    </fieldset>
    <p className="muted">Promemoria consigliato: {p.reminderHoursBefore} ore prima dell’appuntamento (modificabile in Promemoria clienti).</p>
  </>;
}

export function selectionFromForm(formData: FormData, category: BusinessCategory) {
  const p = CATEGORY_PROFILES[category];
  return {
    services: p.services.filter(s => formData.get(`svc_${s.key}`) === "on").map(s => s.key),
    techTypes: p.techTypes.filter((_, i) => formData.get(`tech_${i}`) === "on"),
    modules: p.modules.filter(m => formData.get(`module_${m}`) === "on"),
  };
}
