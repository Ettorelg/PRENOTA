import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { ImageResponse } from "next/og";
import { iconPlan } from "./pwa";

/** Rende davvero un'icona monogramma col motore di next/og e verifica che sia un PNG delle dimensioni giuste. */
describe("generazione PNG dell'icona", () => {
  it("monogramma 192x192 in PNG", async () => {
    const plan = iconPlan({ name: "Studio Anna", category: "HAIR", variant: "192" });
    const response = new ImageResponse(createElement("div", { style: { width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: plan.background, color: "#fff", fontSize: 80 } }, plan.initials), { width: plan.size, height: plan.size });
    const png = Buffer.from(await response.arrayBuffer());
    expect(png.subarray(1, 4).toString()).toBe("PNG");
    expect(png.readUInt32BE(16)).toBe(192);
    expect(png.readUInt32BE(20)).toBe(192);
  }, 30_000);
});
