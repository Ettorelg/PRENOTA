"use client";

import { useActionState } from "react";
import { addWorkNote, updateWorkStatus, type WorkActionState } from "../../actions";

const initial: WorkActionState = { ok: true };

export function StatusActions({ id, actions }: { id: string; actions: { status: string; label: string }[] }) {
  const [state, action, pending] = useActionState(updateWorkStatus, initial);
  return <form action={action} className="work-detail">
    <input type="hidden" name="id" value={id}/>
    <div className="work-actions">{actions.map(item => <button key={item.status} name="status" value={item.status} disabled={pending} className={item.status === "NO_SHOW" ? "ghost-button" : "primary-button"}>{item.label}</button>)}</div>
    {state.message ? <p className={state.ok ? "muted" : "form-error"} role="status">{state.message}</p> : null}
  </form>;
}

export function NoteForm({ id }: { id: string }) {
  const [state, action, pending] = useActionState(addWorkNote, initial);
  return <form action={action} className="work-note-form" key={state.message}>
    <input type="hidden" name="id" value={id}/>
    <textarea name="note" maxLength={500} required placeholder="Es. colore usato, preferenze, allergie…"/>
    <button className="ghost-button" disabled={pending}>Aggiungi nota</button>
    {state.message ? <p className={state.ok ? "muted" : "form-error"} role="status">{state.message}</p> : null}
  </form>;
}
