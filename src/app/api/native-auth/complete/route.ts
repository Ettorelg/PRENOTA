import { headers } from "next/headers";
import { auth } from "@/lib/auth";
import { appScheme } from "@/lib/customer-app/assetlinks";

/** Ultimo passo del login social nel browser di sistema: genera un token monouso e torna all'app. */
export async function GET(request: Request) {
  const APP_SCHEME = appScheme(new URL(request.url).searchParams.get("app"));
  const requestHeaders = await headers();
  const session = await auth.api.getSession({ headers: requestHeaders });
  const target = session
    ? `${APP_SCHEME}://auth?token=${encodeURIComponent((await auth.api.generateOneTimeToken({ headers: requestHeaders })).token)}`
    : `${APP_SCHEME}://auth?error=login`;
  const html = `<!doctype html><html lang="it"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Ritorno all'app</title>
<style>body{font-family:system-ui;background:#f5f6f8;color:#2b2320;display:grid;place-items:center;min-height:100vh;margin:0;text-align:center;padding:24px}a{display:inline-block;background:#6f5145;color:#fff;border-radius:10px;padding:14px 26px;text-decoration:none;font-weight:600}</style></head>
<body><div><h1>${session ? "Accesso completato" : "Accesso non riuscito"}</h1><p>Torna all'app Alpha Prenota per continuare.</p><a href="${target}">Apri l'app</a></div>
<script>location.replace(${JSON.stringify(target)})</script></body></html>`;
  return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
}
