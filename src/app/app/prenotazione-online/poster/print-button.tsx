"use client";
export function PrintButton() {
  return <button type="button" className="primary-button" onClick={() => window.print()}>🖨 Stampa o salva PDF</button>;
}
