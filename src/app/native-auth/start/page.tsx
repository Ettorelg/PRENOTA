"use client";
import { useEffect, useState } from "react";
import { authClient } from "@/lib/auth-client";

/** Aperta nel browser di sistema dall'app: avvia il login social (Google blocca i WebView). */
export default function NativeAuthStart() {
  const [error, setError] = useState("");
  useEffect(() => {
    const search = new URLSearchParams(location.search);
    const provider = search.get("provider") === "apple" ? "apple" : "google";
    const complete = search.get("app") === "clienti" ? "/api/native-auth/complete?app=clienti" : "/api/native-auth/complete";
    authClient.signIn.social({ provider, callbackURL: complete, errorCallbackURL: complete })
      .then(result => { if (result.error) setError("Accesso non disponibile. Torna all'app e riprova."); })
      .catch(() => setError("Servizio di accesso temporaneamente non disponibile."));
  }, []);
  return <main className="auth-shell" style={{ padding: 32, textAlign: "center" }}><p>{error || "Reindirizzamento all'accesso…"}</p></main>;
}
