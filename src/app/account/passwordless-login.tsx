"use client";
import { useRouter } from "next/navigation";
import { FormEvent, useEffect, useRef, useState } from "react";
import { authClient } from "@/lib/auth-client";

const LAST_EMAIL = "alpha-prenota-last-email";

/** Accesso senza password: email → codice a 6 cifre (anche via link nell'email). */
export function PasswordlessLogin({ redirectTo, initialEmail = "", initialCode = "", title = "Accedi senza password" }: { redirectTo: string; initialEmail?: string; initialCode?: string; title?: string }) {
  const router = useRouter();
  const [email, setEmail] = useState(initialEmail);
  const [step, setStep] = useState<"email" | "code">(initialEmail && initialCode ? "code" : "email");
  const [code, setCode] = useState(initialCode);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const autoSubmitted = useRef(false);

  async function verify(address: string, otp: string) {
    setPending(true);
    setMessage("");
    const result = await authClient.signIn.emailOtp({ email: address.trim().toLowerCase(), otp: otp.trim() }).catch(() => ({ error: { message: "" } }));
    if (result.error) {
      setMessage("Codice non valido o scaduto. Richiedine uno nuovo.");
      setPending(false);
      return;
    }
    localStorage.setItem(LAST_EMAIL, address.trim().toLowerCase());
    router.replace(redirectTo);
    router.refresh();
  }

  useEffect(() => {
    if (initialEmail && initialCode && !autoSubmitted.current) {
      autoSubmitted.current = true;
      void verify(initialEmail, initialCode);
    } else if (!initialEmail) {
      const saved = localStorage.getItem(LAST_EMAIL);
      if (saved) void Promise.resolve().then(() => setEmail(saved));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function requestCode(event?: FormEvent) {
    event?.preventDefault();
    setPending(true);
    setMessage("");
    const result = await authClient.emailOtp.sendVerificationOtp({ email: email.trim().toLowerCase(), type: "sign-in" }).catch(() => ({ error: { message: "" } }));
    setPending(false);
    if (result.error) return setMessage("Invio non riuscito. Controlla l'indirizzo e riprova.");
    setStep("code");
    setMessage(`Ti abbiamo inviato un codice a ${email.trim()}. Controlla anche lo spam.`);
  }

  return <div className="passwordless-login">
    <h2>{title}</h2>
    {step === "email" ? <form className="auth-form" onSubmit={requestCode}>
      <label>Email<input type="email" autoComplete="email" required value={email} onChange={e => setEmail(e.target.value)} /></label>
      <button className="primary-button" disabled={pending}>{pending ? "Invio…" : "Ricevi codice di accesso"}</button>
      <p className="muted">Niente password: ricevi un codice via email. Resterai collegato su questo dispositivo.</p>
    </form> : <form className="auth-form" onSubmit={e => { e.preventDefault(); void verify(email, code); }}>
      <label>Codice ricevuto via email<input inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required value={code} onChange={e => setCode(e.target.value.replace(/\D/g, ""))} /></label>
      <button className="primary-button" disabled={pending || code.length !== 6}>{pending ? "Accesso…" : "Accedi"}</button>
      <button type="button" className="ghost-button" disabled={pending} onClick={() => { setStep("email"); setCode(""); setMessage(""); }}>Cambia email o invia di nuovo</button>
    </form>}
    {message ? <p className="muted" role="status">{message}</p> : null}
  </div>;
}
