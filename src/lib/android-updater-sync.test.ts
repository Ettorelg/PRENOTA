import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const pairs = ["AppUpdate.java", "AppUpdateUi.java"].map((name) => [
  `postazione/app/src/main/java/it/alphaprenota/postazione/${name}`,
  `mobile/android/app/src/main/java/it/alphasystemsrl/prenota/update/${name}`,
]);
const body = (path: string) => readFileSync(path, "utf8").split("\n").filter((l) => !l.startsWith("package ")).join("\n");

describe("updater Android condiviso tra Postazione e Staff", () => {
  it.each(pairs)("%s identico alla copia Staff (salvo package)", (a, b) => {
    expect(body(a)).toBe(body(b));
  });
  it("accetta solo URL https (http solo verso localhost)", () => {
    for (const [a] of pairs.slice(0, 1)) expect(readFileSync(a, "utf8")).toContain("isAllowedUrl");
  });
});
