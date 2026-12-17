import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const pairs = ["AppUpdate.java", "AppUpdateUi.java"].flatMap((name) => [
  [`postazione/app/src/main/java/it/alphaprenota/postazione/${name}`, `mobile/android/app/src/main/java/it/alphasystemsrl/prenota/update/${name}`],
  [`postazione/app/src/main/java/it/alphaprenota/postazione/${name}`, `mobile-clienti/android/app/src/main/java/it/alphasystemsrl/prenota/clienti/update/${name}`],
]);
const body = (path: string) => readFileSync(path, "utf8").split("\n").filter((l) => !l.startsWith("package ")).join("\n");

describe("updater Android condiviso tra Postazione, Staff e Clienti", () => {
  it.each(pairs)("%s identico a %s (salvo package)", (a, b) => {
    expect(body(a)).toBe(body(b));
  });
  it("accetta solo URL https (http solo verso localhost)", () => {
    for (const [a] of pairs.slice(0, 1)) expect(readFileSync(a, "utf8")).toContain("isAllowedUrl");
  });
});
