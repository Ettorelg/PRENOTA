import { GetObjectCommand } from "@aws-sdk/client-s3";
import { sql } from "drizzle-orm";
import { ImageResponse } from "next/og";
import { db } from "@/db/client";
import { bucket, bucketConfigured } from "@/lib/bucket";
import { ensureCustomerAppSchema } from "@/lib/customer-app/schema";
import { embeddableLogo, iconPlan, isIconVariant } from "@/lib/customer-app/pwa";

export const runtime = "nodejs";

async function logoDataUrl(key: string | null) {
  if (!key || !bucketConfigured()) return null;
  try {
    const { client, bucketName } = bucket();
    const object = await client.send(new GetObjectCommand({ Bucket: bucketName, Key: key }));
    if (!embeddableLogo(object.ContentType) || !object.Body) return null;
    const bytes = Buffer.from(await object.Body.transformToByteArray());
    if (bytes.length > 4 << 20) return null;
    return `data:${object.ContentType};base64,${bytes.toString("base64")}`;
  } catch (error) {
    console.error("Icona PWA: logo non leggibile", error instanceof Error ? error.message : error);
    return null;
  }
}

/** Icone PNG dell'app installata del salone: logo (se PNG/JPEG) oppure monogramma col colore della categoria. */
export async function GET(_request: Request, { params }: { params: Promise<{ slug: string; variant: string }> }) {
  const { slug, variant } = await params;
  if (!isIconVariant(variant)) return new Response("Non trovata", { status: 404 });
  await ensureCustomerAppSchema();
  const [b] = (await db.execute(sql`select name, logo_key, business_category, active from businesses where slug=${slug} limit 1`)).rows as { name: string; logo_key: string | null; business_category: string | null; active: boolean }[];
  if (!b?.active) return new Response("Non trovata", { status: 404 });
  const plan = iconPlan({ name: b.name, category: b.business_category, variant, logoDataUrl: await logoDataUrl(b.logo_key) });
  const inner = plan.size - plan.padding * 2;
  return new ImageResponse(
    <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: plan.background }}>
      {plan.logo
        // eslint-disable-next-line @next/next/no-img-element
        ? <img src={plan.logo} width={inner} height={inner} style={{ objectFit: "contain" }} alt="" />
        : <div style={{ display: "flex", color: "#ffffff", fontSize: Math.round(inner * (plan.initials.length > 1 ? 0.42 : 0.55)), fontWeight: 700, letterSpacing: -2 }}>{plan.initials}</div>}
    </div>,
    { width: plan.size, height: plan.size, headers: { "Cache-Control": "public, max-age=86400, stale-while-revalidate=604800" } },
  );
}
