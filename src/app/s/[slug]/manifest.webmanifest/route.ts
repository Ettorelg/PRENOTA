import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import { businesses } from "@/db/schema";

/** Manifest PWA per singolo salone: l'app installata si apre direttamente sulla sua pagina di prenotazione. */
export async function GET(_request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const [b] = await db.select({ name: businesses.name, logoKey: businesses.logoKey, active: businesses.active }).from(businesses).where(eq(businesses.slug, slug)).limit(1);
  if (!b?.active) return new Response("Non trovato", { status: 404 });
  const icons = [
    ...(b.logoKey ? [{ src: `/api/media/view?salon=${encodeURIComponent(slug)}&kind=logo`, sizes: "512x512", type: "image/png", purpose: "any" }] : []),
    { src: "/pwa/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
    { src: "/pwa/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
    { src: "/pwa/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
  ];
  const manifest = {
    id: `/s/${slug}`,
    name: b.name,
    short_name: b.name.length > 12 ? b.name.slice(0, 12) : b.name,
    description: `Prenota online da ${b.name}`,
    start_url: `/s/${slug}?source=app`,
    scope: `/s/${slug}`,
    display: "standalone",
    background_color: "#f5f6f8",
    theme_color: "#6f5145",
    lang: "it",
    icons,
  };
  return new Response(JSON.stringify(manifest), { headers: { "Content-Type": "application/manifest+json", "Cache-Control": "public, max-age=3600" } });
}
