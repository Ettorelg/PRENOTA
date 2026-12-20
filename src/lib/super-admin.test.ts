import { beforeEach, describe, expect, it, vi } from "vitest";

const session: { current: { user: { id: string; email: string } } | null } = { current: null };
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
    session.current = { user: { id: "u1", email: "titolare@example.com" } };
    await expect(requireSuperAdmin()).rejects.toThrow("NOT_FOUND");
  });
  it("il super-admin passa (maiuscole ignorate)", async () => {
    session.current = { user: { id: "admin-1", email: "EttoreLoGreco@gmail.com" } };
    await expect(requireSuperAdmin()).resolves.toMatchObject({ email: "EttoreLoGreco@gmail.com" });
    expect(isSuperAdminEmail("x@y.it")).toBe(false);
  });
  it("con SUPERADMIN_USER_ID impostato serve anche l'id giusto", async () => {
    vi.stubEnv("SUPERADMIN_USER_ID", "admin-1");
    session.current = { user: { id: "intruso", email: "ettorelogreco@gmail.com" } };
    await expect(requireSuperAdmin()).rejects.toThrow("NOT_FOUND");
    session.current = { user: { id: "admin-1", email: "ettorelogreco@gmail.com" } };
    await expect(requireSuperAdmin()).resolves.toMatchObject({ id: "admin-1" });
    vi.unstubAllEnvs();
  });
});
