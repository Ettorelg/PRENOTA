"use client";

import { QRCodeSVG } from "qrcode.react";
import { useState } from "react";

export function BookingLinkCard({ url, qrSize = 132 }: { url: string; qrSize?: number }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 1800); }
    catch { window.prompt("Copia il link", url); }
  }
  async function share() {
    if (navigator.share) { try { await navigator.share({ title: "Prenota online", url }); } catch { /* annullato */ } }
    else await copy();
  }
  return <div className="dash-booking">
    <div>
      <div className="dash-copy"><input readOnly value={url} aria-label="Link di prenotazione" onFocus={event => event.currentTarget.select()}/><button type="button" className="primary-button" onClick={copy}>{copied ? "Copiato ✓" : "Copia"}</button></div>
      <div className="button-row" style={{ marginTop: 0, flexWrap: "wrap" }}><button type="button" className="ghost-button" onClick={share}>Condividi</button><a className="ghost-button link-button" href={url} target="_blank" rel="noreferrer">Apri pagina</a></div>
    </div>
    <div className="dash-qr"><QRCodeSVG value={url} size={qrSize} marginSize={1}/></div>
  </div>;
}
