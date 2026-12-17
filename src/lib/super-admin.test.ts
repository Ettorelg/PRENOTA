import { beforeEach, describe, expect, it, vi } from "vitest";

const session: { current: { user: { email: string } } | null } = { current: null };
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("@/lib/auth", () => ({ auth: { api: { getSession: async () => session.current } } }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => { throw new Error(`REDIRECT:${to}`); },
  notFound: () => { throw new Error("NOT_FOUND"); },
}));

const { requireSuperAdmin, isSuperAdminEmail } = await import("./super-admin");

describe("guardia super-admin", () => {
  beforeEach(() => { session.current = null; });
  it("senza sessione rimanda al login", async () => {
    await expect(requireSuperAdmin()).rejects.toThrow("REDIRECT:/login");
  });
  it("un titolare qualsiasi riceve 404", async () => {
    session.current = { user: { email: "titolare@example.com" } };
    await expect(requireSuperAdmin()).rejects.toThrow("NOT_FOUND");
  });
  it("il super-admin passa (maiuscole ignorate)", async () => {
    session.current = { user: { email: "EttoreLoGreco@gmail.com" } };
    await expect(requireSuperAdmin()).resolves.toMatchObject({ email: "EttoreLoGreco@gmail.com" });
    expect(isSuperAdminEmail("x@y.it")).toBe(false);
  });
});
