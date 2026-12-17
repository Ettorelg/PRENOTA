import { beforeAll, describe, expect, it } from "vitest";

describe("link firmati del promemoria", () => {
  beforeAll(() => { process.env.REMINDER_LINK_SECRET = "segreto-di-test"; process.env.APP_URL = "https://app.example"; });
  it("'Chiedi di spostare' porta alla pagina firmata senza login", async () => {
    const { reminderLinks, reminderToken, verifyReminderToken } = await import("./links");
    const id = "11111111-2222-3333-4444-555555555555";
    const links = reminderLinks(id);
    expect(links.reschedule).toBe(`https://app.example/promemoria/${encodeURIComponent(reminderToken(id))}/sposta`);
    expect(links.reschedule).not.toContain("/account/");
    expect(verifyReminderToken(decodeURIComponent(links.reschedule.split("/")[4]))).toBe(id);
    expect(verifyReminderToken(`${id}.manomesso`)).toBeNull();
  });
});
