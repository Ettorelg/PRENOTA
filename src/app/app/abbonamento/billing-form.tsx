"use client";

import { useActionState, useEffect, useRef } from "react";
import { saveBillingDetails, type BillingFormState } from "./actions";

type Props = { initial: Record<string, string>; intent: { plan: string; interval: string } | null };

export function BillingForm({ initial, intent }: Props) {
  const [state, action, pending] = useActionState<BillingFormState, FormData>(saveBillingDetails, {});
  const formRef = useRef<HTMLFormElement>(null);
  const values = state.values ?? initial;
  // Dopo un errore porta il campo sbagliato in vista e ci mette il cursore (utile da telefono).
  useEffect(() => {
    if (!state.error) return;
    const target = (state.field && formRef.current?.querySelector<HTMLInputElement>(`[name="${state.field}"]`)) || formRef.current;
    target?.scrollIntoView({ behavior: "smooth", block: "center" });
    if (target instanceof HTMLInputElement) target.focus();
  }, [state]);
  const err = (name: string) => state.field === name ? <span className="error-message" role="alert">{state.error}</span> : null;
  const field = (name: string, label: string, extra: React.InputHTMLAttributes<HTMLInputElement> = {}) =>
    <label>{label}<input name={name} defaultValue={values[name] ?? ""} aria-invalid={state.field === name || undefined} {...extra}/>{err(name)}</label>;
  // key: i valori restituiti dopo un errore rimpiazzano quelli iniziali (input non controllati).
  return <form key={JSON.stringify(values)} ref={formRef} action={action} className="compact-form stacked" data-testid="billing-form">
    {state.error && !state.field ? <p className="error-message" role="alert">{state.error}</p> : null}
    {field("billingName", "Ragione sociale o nome *", { required: true })}
    <p className="muted">Indica la partita IVA oppure, se non ce l’hai, il codice fiscale. *</p>
    {field("vatNumber", "Partita IVA", { inputMode: "numeric", placeholder: "11 cifre" })}
    {field("taxCode", "Codice fiscale", { placeholder: "16 caratteri" })}
    <p className="muted">Con partita IVA serve il codice SDI oppure la PEC. *</p>
    {field("sdiCode", "Codice destinatario SDI", { maxLength: 7, placeholder: "7 caratteri" })}
    {field("pec", "PEC", { type: "email" })}
    {field("billingAddress", "Indirizzo *", { required: true })}
    {field("billingCity", "Comune *", { required: true })}
    {field("billingPostalCode", "CAP *", { inputMode: "numeric", required: true, maxLength: 5 })}
    {intent ? <><input type="hidden" name="piano" value={intent.plan}/><input type="hidden" name="intervallo" value={intent.interval}/></> : null}
    <input type="hidden" name="billingCountry" value={values.billingCountry || "IT"}/>
    <button className="primary-button" disabled={pending}>{pending ? "Salvataggio…" : "Salva dati di fatturazione"}</button>
    <p className="muted">* obbligatorio. La fattura elettronica (SDI) viene emessa da Alpha Prenota con questi dati; Stripe invia la ricevuta del pagamento.</p>
  </form>;
}
