import { sql } from "drizzle-orm";
import { db } from "@/db/client";
import { ensureCustomerAppSchema } from "@/lib/customer-app/schema";
import { salonManifest } from "@/lib/customer-app/pwa";

/** Manifest PWA per singolo salone: l'app installata si apre direttamente sulla sua pagina di prenotazione. */
export async function GET(_request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  await ensureCustomerAppSchema();
  const [b] = (await db.execute(sql`select name, active, business_category, updated_at from businesses where slug=${slug} limit 1`)).rows as { name: string; active: boolean; business_category: string | null; updated_at: Date }[];
  if (!b?.active) return new Response("Non trovato", { status: 404 });
  const manifest = salonManifest({ slug, name: b.name, category: b.business_category, version: String(new Date(b.updated_at).getTime()) });
  return new Response(JSON.stringify(manifest), { headers: { "Content-Type": "application/manifest+json", "Cache-Control": "public, max-age=3600" } });
}
