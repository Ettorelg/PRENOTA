import { cp, mkdir } from "node:fs/promises";

await mkdir(".next/standalone/.next", { recursive: true });
await cp(".next/static", ".next/standalone/.next/static", { recursive: true, force: true });
try {
  await cp("public", ".next/standalone/public", { recursive: true, force: true });
} catch (error) {
  if (error.code !== "ENOENT") throw error;
}
// APK e manifest degli aggiornamenti in-app (letti da /api/app-updates)
try {
  await cp("app-updates", ".next/standalone/app-updates", { recursive: true, force: true });
} catch (error) {
  if (error.code !== "ENOENT") throw error;
}
