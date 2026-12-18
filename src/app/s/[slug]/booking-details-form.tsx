"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useFormStatus } from "react-dom";
import { authClient } from "@/lib/auth-client";
import { calculateBookingPriceCents } from "@/modules/fidelity/domain/booking-price";
import { amountDue, type PaymentChoice, type PaymentRule } from "@/lib/online-payments/fees";

type Reward = { id: string; points: number; type: string; value: number; serviceId: string | null };
type Slot = { staffId: string; localStart: string; label: string; operatorsLabel: string; availableSeats: number; totalAvailableSeats: number };

const inputStyle = { minHeight: 46, padding: "10px 12px", border: "1px solid #d8cec8", borderRadius: 11, width: "100%" };
const euro = (value: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR" }).format(value);

/**
 * Pulsante di conferma: disabilitato finché il modulo non è pronto (idratato, chiave anti-doppione generata)
 * e durante l'invio, con spinner. L'invio con pagamento online crea la sessione Stripe prima del redirect e
 * può richiedere qualche secondo: senza riscontro il primo clic sembrava "non fare nulla".
 */
function ConfirmButton({ label, ready }: { label: string; ready: boolean }) {
  const { pending } = useFormStatus();
  return <button className="primary-button booking-submit-button" type="submit" disabled={!ready || pending} aria-busy={pending} data-testid="booking-submit">
    {pending ? <><span className="booking-spinner" aria-hidden="true"/> Attendi…</> : label}
  </button>;
}

function rewardLabel(reward: Reward) {
  if (reward.type === "FREE_SERVICE") return `${reward.points} punti · servizio omaggio`;
  if (reward.type === "DISCOUNT_PERCENT") return `${reward.points} punti · ${reward.value}% di sconto`;
  return `${reward.points} punti · ${euro(reward.value / 100)} di sconto`;
}

export function BookingDetailsForm({ action, slug, serviceId, slots, name, email, phone, rewards, basePrice, promotionDiscount, allowRewardStacking, additionalServiceIds, additionalPrice, additionalDuration, showAvailableSeats, pet, payment }: {
  action: (formData: FormData) => void | Promise<void>;
  slug: string;
  serviceId: string;
  slots: Slot[];
  name: string;
  email: string;
  phone: string;
  rewards: Reward[];
  basePrice: number;
  promotionDiscount: number;
  allowRewardStacking: boolean;
  additionalServiceIds: string[];
  additionalPrice: number;
  additionalDuration: number;
  showAvailableSeats: boolean;
  /** Toelettatura: animali del cliente collegato e taglia scelta (per un nuovo animale). */
  pet?: { pets: { id: string; name: string; species: string; size: string }[]; size: string; selectedId: string | null; breeds: string[] } | null;
  /** Pagamento online richiesto dal salone (Stripe): regola effettiva del servizio e ore di preavviso per il rimborso. */
  payment?: (PaymentRule & { refundHours: number }) | null;
}) {
  const [choice, setChoice] = useState<PaymentChoice>("DEPOSIT");
  const [selected, setSelected] = useState("");
  const [guest, setGuest] = useState(false);
  const [rewardId, setRewardId] = useState("");
  const [petChoice, setPetChoice] = useState(pet?.selectedId ?? pet?.pets.find(p => p.size === pet.size)?.id ?? "new");
  const ref = useRef<HTMLFormElement>(null);
  // Generata solo sul client e stabile tra i render: prima era crypto.randomUUID() nel render, quindi diversa
  // tra server e client (mismatch di idratazione) e rigenerata a ogni cambio di stato.
  const [idempotencyKey, setIdempotencyKey] = useState("");
  // eslint-disable-next-line react-hooks/set-state-in-effect -- chiave generata una sola volta dopo l'idratazione
  useEffect(() => { setIdempotencyKey(crypto.randomUUID()); }, []);
  const submittedRef = useRef(false);
  const logged = Boolean(email);
  const canAuto = logged && phone.trim().length >= 6;
  const accountName = name.trim() || email.split("@")[0] || "Cliente";
  const reward = rewards.find((item) => item.id === rewardId);
  const price = useMemo(() => calculateBookingPriceCents(Math.round(basePrice * 100), promotionDiscount, reward, allowRewardStacking) / 100 + additionalPrice, [basePrice, promotionDiscount, reward, allowRewardStacking, additionalPrice]);
  const selectedSlot = slots.find((slot) => slot.localStart === selected);
  const totalCents = Math.round(price * 100);
  const due = payment ? amountDue(totalCents, payment, choice) : null;
  const confirmLabel = due ? `Paga ${euro(due.cents / 100)} e conferma` : "Conferma prenotazione";

  async function google() {
    await authClient.signIn.social({ provider: "google", callbackURL: window.location.href });
  }

  return <form ref={ref} action={async (formData) => { if (submittedRef.current) return; submittedRef.current = true; try { await action(formData); } finally { submittedRef.current = false; } }} className="public-booking-form">
    <input type="hidden" name="slug" value={slug}/>
    <input type="hidden" name="serviceId" value={serviceId}/>
    <input type="hidden" name="additionalServiceIds" value={additionalServiceIds.join(",")}/>
    <input type="hidden" name="idempotencyKey" value={idempotencyKey}/>
    {canAuto ? <><input type="hidden" name="customerName" value={accountName}/><input type="hidden" name="email" value={email}/><input type="hidden" name="phone" value={phone}/></> : null}

    <div className="booking-times-column">
      <p className="eyebrow">Orari disponibili</p>
      <div className="slot-grid">{slots.map((slot) => <label className="slot" key={slot.localStart}>
        <input type="radio" name="selection" value={`${slot.staffId}|${slot.localStart}`} required onChange={() => { setSelected(slot.localStart); setGuest(false); }}/>
        <span>{slot.label}<small>{slot.operatorsLabel}</small>{showAvailableSeats ? slot.totalAvailableSeats > 1 ? <small className="slot-seats">{slot.totalAvailableSeats} posti disponibili</small> : <small className="slot-seats last-seat">Ultimo posto disponibile</small> : null}</span>
      </label>)}</div>
    </div>

    <aside className="booking-confirmation-panel">
      <p className="eyebrow">Riepilogo</p>
      <h3>{selectedSlot ? `Appuntamento alle ${selectedSlot.label}` : "Scegli un orario"}</h3>
      {!selectedSlot ? <p className="muted">Seleziona una disponibilità a sinistra per confermare.</p> : null}

      {selected && logged && rewards.length ? <section className="booking-reward-picker">
        <div><strong>Usa i tuoi punti</strong><p className="muted">Saranno scalati soltanto dopo la conferma.</p></div>
        <select name="rewardRuleId" value={rewardId} onChange={(event) => setRewardId(event.target.value)}><option value="">Non usare punti</option>{rewards.map((item) => <option value={item.id} key={item.id}>{rewardLabel(item)}</option>)}</select>
      </section> : null}
      {selected && pet ? <section className="booking-pet-picker"><strong>Il tuo animale</strong>
        {pet.pets.length ? <select name="petId" value={petChoice} onChange={(event) => setPetChoice(event.target.value)} aria-label="Scegli l'animale">{pet.pets.map(p => <option key={p.id} value={p.id}>{p.species === "CAT" ? "🐈" : p.species === "OTHER" ? "🐾" : "🐕"} {p.name}{p.size !== pet.size ? " (taglia diversa: cambia la taglia sopra)" : ""}</option>)}<option value="new">+ Aggiungi un altro animale</option></select> : <input type="hidden" name="petId" value="new"/>}
        {petChoice === "new" || !pet.pets.length ? <div className="booking-pet-new">
          <input name="petName" placeholder="Nome dell'animale" required maxLength={60} style={inputStyle}/>
          <select name="petSpecies" defaultValue="DOG" style={inputStyle} aria-label="Specie"><option value="DOG">Cane</option><option value="CAT">Gatto</option><option value="OTHER">Altro</option></select>
          <input name="petBreed" placeholder="Razza (facoltativa)" list="booking-breeds" maxLength={80} style={inputStyle}/>
          <datalist id="booking-breeds">{pet.breeds.map(b => <option key={b} value={b}/>)}</datalist>
          <input type="hidden" name="petSize" value={pet.size}/>
        </div> : null}
      </section> : null}
      {selected ? <p className="booking-final-price"><span>Totale prenotazione</span><strong>{euro(price)}</strong></p> : null}
      {selected && due && payment ? <section className="booking-payment-step" data-testid="booking-payment-step">
        <strong>Pagamento online</strong>
        {payment.mode === "CHOICE" ? <div className="booking-payment-choice" role="radiogroup" aria-label="Cosa vuoi pagare ora">
          {(["DEPOSIT", "FULL"] as const).map(option => { const value = amountDue(totalCents, payment, option); return value ? <label key={option} className="checkbox-row"><input type="radio" name="paymentChoice" value={option} checked={choice === option} onChange={() => setChoice(option)}/>{option === "FULL" ? `Paga tutto ora (${euro(value.cents / 100)})` : `Lascia un acconto (${euro(value.cents / 100)})`}</label> : null; })}
        </div> : <input type="hidden" name="paymentChoice" value={due.kind}/>}
        <p className="booking-payment-summary"><span>Paghi ora con carta</span><strong>{euro(due.cents / 100)}</strong></p>
        {totalCents > due.cents ? <p className="booking-payment-summary"><span>Da saldare in salone</span><strong>{euro((totalCents - due.cents) / 100)}</strong></p> : null}
        <p className="muted">Pagamento sicuro con Stripe. L’orario resta riservato per 30 minuti. Annullando almeno {payment.refundHours} ore prima ricevi il rimborso completo; dopo, {due.kind === "FULL" ? "l’importo" : "l’acconto"} viene trattenuto.</p>
      </section> : null}
      {selected && additionalServiceIds.length ? <p className="muted">{additionalServiceIds.length} servizi aggiuntivi · {additionalDuration ? `+${additionalDuration} minuti` : "nessun tempo aggiuntivo"}</p> : null}

      {selected && !guest ? <section className="booking-confirm-actions">
        {canAuto ? <><p className="muted">Prenoti come <strong>{accountName}</strong>.</p><ConfirmButton label={confirmLabel} ready={Boolean(idempotencyKey)}/></> : <>
          <button type="button" className="primary-button" onClick={() => setGuest(true)}>{logged ? "Inserisci telefono e conferma" : "Prenota come ospite"}</button>
          {!logged ? <button type="button" className="ghost-button" onClick={google}>Accedi con Google</button> : null}
        </>}
      </section> : null}

      {guest ? <section className="booking-guest-fields">
        <h3>I tuoi dati</h3>
        <input style={inputStyle} name="customerName" defaultValue={logged ? accountName : ""} placeholder="Nome e cognome" required readOnly={logged}/>
        <input style={inputStyle} name="email" type="email" defaultValue={email} placeholder="Email" required readOnly={logged}/>
        <input style={inputStyle} name="phone" type="tel" defaultValue={phone} placeholder="Telefono" required/>
        <ConfirmButton label={confirmLabel} ready={Boolean(idempotencyKey)}/>
        {!logged ? <button type="button" className="ghost-button" onClick={google}>Accedi con Google e conferma</button> : null}
      </section> : null}
    </aside>
  </form>;
}
