import { NextResponse, type NextRequest } from "next/server";
import { salonsBySlug, searchSalons } from "@/lib/customer-app/directory";

export const dynamic = "force-dynamic";

/** Elenco pubblico dei saloni per l'app clienti: ?q=nome o città, oppure ?slugs=a,b per le schede dei saloni salvati. */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const slugs = params.get("slugs");
  const salons = slugs != null ? await salonsBySlug(slugs.split(",")) : await searchSalons(params.get("q") ?? "");
  return NextResponse.json({ salons }, { headers: { "Cache-Control": "no-store" } });
}
