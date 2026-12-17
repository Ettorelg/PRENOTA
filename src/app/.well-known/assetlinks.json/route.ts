import { assetLinks } from "@/lib/customer-app/assetlinks";

export const dynamic = "force-dynamic";

/** Verifica degli App Link Android: i link https://…/s/<salone> si aprono nell'app Alpha Prenota clienti. */
export function GET() {
  return Response.json(assetLinks(), { headers: { "Cache-Control": "public, max-age=3600" } });
}
