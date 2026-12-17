import { NextResponse } from "next/server";
import { requireBusinessContext } from "@/lib/business-context";
import { consentHtml, getConsent, signatureUrl } from "@/lib/consents/service";

/** Documento stampabile del consenso (Stampa → Salva come PDF). La firma è servita da un URL firmato di 10 minuti. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const context = await requireBusinessContext();
  if (context.role === "STAFF") return new NextResponse("Non autorizzato", { status: 403 });
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new NextResponse("Non trovato", { status: 404 });
  const record = await getConsent(context.businessId, id);
  if (!record) return new NextResponse("Non trovato", { status: 404 });
  const html = consentHtml({ businessName: context.businessName, record, signatureSrc: await signatureUrl(context.businessId, record.signatureKey) });
  return new NextResponse(html.replace("</body>", `<script>window.onload=()=>setTimeout(()=>window.print(),300)</script></body>`), { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });
}
