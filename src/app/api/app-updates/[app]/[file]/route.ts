import { isUpdateApp, openApk } from "@/lib/app-updates/manifest";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(_request: Request, ctx: { params: Promise<{ app: string; file: string }> }) {
  const { app, file } = await ctx.params;
  if (!isUpdateApp(app)) return new Response("Not found", { status: 404 });
  const apk = await openApk(app, decodeURIComponent(file));
  if (!apk) return new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
  return new Response(apk.stream(), {
    headers: {
      "Content-Type": "application/vnd.android.package-archive",
      "Content-Length": String(apk.size),
      "Content-Disposition": `attachment; filename="${apk.entry.file}"`,
      // il nome file contiene la versione: contenuto immutabile
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-SHA256": apk.entry.sha256,
    },
  });
}
