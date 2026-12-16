"use client";
import { useState } from "react";
import { createActivationCode } from "./actions";

export function ActivationCodeButton() {
  const [code, setCode] = useState<{ code: string; expiresAt: string }>();
  const [busy, setBusy] = useState(false);
  return <div className="activation-code">
    <button type="button" className="primary-button" disabled={busy} onClick={async () => { setBusy(true); try { setCode(await createActivationCode()); } finally { setBusy(false); } }}>{busy ? "Generazione…" : "Genera codice di attivazione"}</button>
    {code ? <p><strong style={{ fontSize: 32, letterSpacing: 4 }}>{code.code}</strong><br /><span className="muted">Inseriscilo nell'app postazione entro le {new Date(code.expiresAt).toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" })}. Valido una sola volta.</span></p> : null}
  </div>;
}
