import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/** Ogni ensure*Schema memoizza la promessa: se fallisce deve azzerarla, altrimenti l'errore resta in cache fino al riavvio. */
describe("ensure*Schema", () => {
  const dir = join(__dirname);
  const files = [
    ...readdirSync(dir).filter(name => /^ensure-.*-schema\.ts$/.test(name)).map(name => join(dir, name)),
    join(dir, "reminders/schema.ts"), join(dir, "stations/schema.ts"),
  ];
  it.each(files)("%s azzera la promessa memoizzata in caso di errore", file => {
    const source = readFileSync(file, "utf8").replace(/\s+/g, "");
    const variable = /let(\w+):Promise<void>\|undefined/.exec(source)?.[1];
    expect(variable).toBeTruthy();
    expect(source).toContain(`${variable}=undefined;throwerror`);
  });
});
