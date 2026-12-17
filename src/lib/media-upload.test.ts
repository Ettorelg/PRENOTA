import { describe, expect, it } from "vitest";
import { imageTypeFromBytes, sniffImageType } from "./media-upload";

const bytes = (...values: number[]) => new Uint8Array([...values, ...new Array(16).fill(0)]);
describe("imageTypeFromBytes", () => {
  it("riconosce JPEG, PNG e WebP dai magic byte", () => {
    expect(imageTypeFromBytes(bytes(0xff, 0xd8, 0xff, 0xdb))).toBe("image/jpeg");
    expect(imageTypeFromBytes(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a))).toBe("image/png");
    expect(imageTypeFromBytes(bytes(0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50))).toBe("image/webp");
  });
  it("rifiuta GIF, SVG/HTML, RIFF non WebP e file troppo corti", () => {
    expect(imageTypeFromBytes(bytes(0x47, 0x49, 0x46, 0x38))).toBeNull();
    expect(imageTypeFromBytes(new TextEncoder().encode("<svg xmlns=..."))).toBeNull();
    expect(imageTypeFromBytes(bytes(0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x41, 0x56, 0x49, 0x20))).toBeNull();
    expect(imageTypeFromBytes(new Uint8Array([0xff, 0xd8]))).toBeNull();
  });
  it("sniffImageType usa il contenuto, non il tipo dichiarato", async () => {
    expect(await sniffImageType(new File([bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)], "x.jpg", { type: "image/jpeg" }))).toBe("image/png");
    expect(await sniffImageType(new File([new TextEncoder().encode("<html>")], "x.png", { type: "image/png" }))).toBeNull();
    expect(await sniffImageType("not a file")).toBeNull();
  });
});
