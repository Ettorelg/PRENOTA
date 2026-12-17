import Link from "next/link";
import { redirect } from "next/navigation";
import { requireBusinessContext } from "@/lib/business-context";
import { QRCodeSVG } from "qrcode.react";
import { readBusinessCategory } from "@/lib/categories/apply";
import { themeColorFor } from "@/lib/customer-app/pwa";
import { PrintButton } from "./print-button";
import "./poster.css";

export const dynamic = "force-dynamic";

/** Locandina stampabile (A4/A5) "Scarica la nostra app": QR del salone e istruzioni per webapp e app Android. */
export default async function PosterPage({ searchParams }: { searchParams: Promise<{ formato?: string }> }) {
  const context = await requireBusinessContext();
  if (context.role !== "OWNER") redirect("/app/agenda");
  const format = (await searchParams).formato === "A5" ? "A5" : "A4";
  const base = process.env.APP_URL ?? "https://prenota.alphasystemsrl.it";
  const url = `${base}/s/${context.businessSlug}?install=1`;
  const color = themeColorFor((await readBusinessCategory(context.businessId)).category);
  return <div className={`poster-page poster-${format}`}>
    <div className="poster-toolbar">
      <Link className="ghost-button" href="/app/prenotazione-online">← Indietro</Link>
      <Link className={format === "A4" ? "primary-button" : "ghost-button"} href="?formato=A4">A4</Link>
      <Link className={format === "A5" ? "primary-button" : "ghost-button"} href="?formato=A5">A5</Link>
      <PrintButton />
    </div>
    <article className="poster-sheet" style={{ ["--poster-color" as string]: color }} aria-label="Locandina Scarica la nostra app">
      <header><p>Prenota quando vuoi</p><h1>Scarica la nostra app</h1><h2>{context.businessName}</h2></header>
      <div className="poster-qr"><QRCodeSVG value={url} size={format === "A4" ? 300 : 220} level="M" marginSize={2} /><small>{url.replace(/^https?:\/\//, "").replace("?install=1", "")}</small></div>
      <section className="poster-options">
        <div><h3>📱 Senza scaricare nulla</h3><ol><li>Inquadra il QR con la fotocamera.</li><li><b>iPhone</b>: in Safari tocca <b>Condividi</b> → <b>Aggiungi alla schermata Home</b>.</li><li><b>Android</b>: tocca <b>Installa</b> (o menu ⋮ → <b>Installa app</b>).</li></ol></div>
        <div><h3>🤖 App Alpha Prenota (Android)</h3><ol><li>Scarica <b>Alpha Prenota</b> da Google Play.</li><li>Tocca <b>Scansiona il QR del salone</b>.</li><li>Prenota, ricevi conferme e promemoria e consulta i punti fedeltà.</li></ol></div>
      </section>
      <footer>Prenotazioni online con Alpha Prenota</footer>
    </article>
  </div>;
}
