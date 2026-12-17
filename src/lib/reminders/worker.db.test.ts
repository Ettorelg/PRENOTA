import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Test d'integrazione col DB reale (eseguito solo con REMINDER_DB_TEST=1 e DATABASE_URL di un DB di sviluppo
 * con l'attività "demo"). Resend è simulato: nessuna email reale.
 */
const run = process.env.REMINDER_DB_TEST === "1" && Boolean(process.env.DATABASE_URL);

describe.skipIf(!run)("worker promemoria (DB)", () => {
  const sent: Array<{ to: string[]; subject: string; html: string; key: string | null }> = [];
  let ctx: { db: typeof import("@/db/client").db; sql: typeof import("drizzle-orm").sql; businessId: string; appointmentId: string; customerId: string; demoCustomerId: string; demoAppointmentId: string };
  const now = new Date("2030-03-28T09:00:00Z"); // sabato, vigilia del passaggio all'ora legale

  beforeAll(async () => {
    process.env.RESEND_API_KEY = "re_test";
    process.env.RESEND_FROM_EMAIL = "Test <test@example.com>";
    process.env.BETTER_AUTH_SECRET ||= "test-secret-test-secret-test-secret";
    vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
      if (!String(url).includes("api.resend.com")) throw new Error(`fetch inatteso: ${url}`);
      const body = JSON.parse(String(init.body));
      sent.push({ to: body.to, subject: body.subject, html: body.html, key: (init.headers as Record<string, string>)["Idempotency-Key"] ?? null });
      return new Response(JSON.stringify({ id: "x" }), { status: 200 });
    }));
    const { db } = await import("@/db/client");
    const { sql } = await import("drizzle-orm");
    const { ensureReminderSchema } = await import("./schema");
    await ensureReminderSchema();
    const ref = (await db.execute(sql`select a.business_id, a.location_id, a.staff_id, a.service_id from appointments a join businesses b on b.id = a.business_id where b.slug = 'demo' limit 1`)).rows[0] as Record<string, string>;
    const businessId = ref.business_id;
    const customer = (await db.execute(sql`insert into customer_relations (business_id, name, email) values (${businessId}, 'Test Promemoria', 'promemoria-test@example.com') returning id`)).rows[0] as { id: string };
    const demo = (await db.execute(sql`insert into customer_relations (business_id, name) values (${businessId}, 'DEMO senza email') returning id`)).rows[0] as { id: string };
    const insert = async (customerId: string, startsAt: string, key: string, status = "BOOKED") => ((await db.execute(sql`insert into appointments (business_id, location_id, customer_relation_id, staff_id, service_id, service_name, duration_minutes, price, starts_at, ends_at, timezone, status, idempotency_key, notes, created_at)
      values (${businessId}, ${ref.location_id}, ${customerId}, ${ref.staff_id}, ${ref.service_id}, 'Taglio test', 30, '20', ${startsAt}, ${new Date(new Date(startsAt).getTime() + 1800_000).toISOString()}, 'Europe/Rome', ${status}, ${key}, 'DEMO', '2030-03-01T00:00:00Z') returning id`)).rows[0] as { id: string }).id;
    // Domenica 29/3/2030 10:00 Roma (UTC+2 dopo il cambio) = 08:00Z; 24h prima = 28/3 08:00Z (già dovuto alle 09:00Z).
    const appointmentId = await insert(customer.id, "2030-03-29T08:00:00Z", `reminder-test-${Date.now()}`);
    const demoAppointmentId = await insert(demo.id, "2030-03-29T08:30:00Z", `reminder-test-demo-${Date.now()}`);
    await insert(customer.id, "2030-03-29T09:00:00Z", `reminder-test-cancelled-${Date.now()}`, "CANCELLED");
    await db.execute(sql`insert into reminder_settings (business_id, enabled, channel_push, channel_whatsapp) values (${businessId}, true, false, false) on conflict (business_id) do update set enabled = true, mode = 'HOURS_BEFORE', hours_before = 24, short_enabled = false, channel_email = true, channel_push = false, channel_whatsapp = false`);
    ctx = { db, sql, businessId, appointmentId, customerId: customer.id, demoCustomerId: demo.id, demoAppointmentId };
  });

  afterAll(async () => {
    if (!ctx) return;
    const { db, sql } = ctx;
    await db.execute(sql`delete from appointments where customer_relation_id in (${ctx.customerId}, ${ctx.demoCustomerId})`);
    await db.execute(sql`delete from customer_relations where id in (${ctx.customerId}, ${ctx.demoCustomerId})`);
    await db.execute(sql`update reminder_settings set enabled = false where business_id = ${ctx.businessId}`);
    vi.unstubAllGlobals();
  });

  it("invia una sola email per appuntamento anche con cicli ripetuti o concorrenti", async () => {
    const { sendDueAppointmentReminders } = await import("@/lib/appointment-reminders");
    const results = await Promise.all([sendDueAppointmentReminders(now), sendDueAppointmentReminders(now)]);
    await sendDueAppointmentReminders(new Date(now.getTime() + 120_000));
    expect(results.some(r => r.skippedLock)).toBe(true);
    const mine = sent.filter(m => m.to[0] === "promemoria-test@example.com");
    expect(mine).toHaveLength(1);
    expect(mine[0].html).toContain("Taglio test");
    expect(mine[0].html).toContain("/promemoria/");
    expect(mine[0].key).toContain(ctx.appointmentId);
    const log = (await ctx.db.execute(ctx.sql`select status, channel from reminder_log where appointment_id = ${ctx.appointmentId}`)).rows;
    expect(log).toEqual([{ status: "SENT", channel: "EMAIL" }]);
    const demoLog = (await ctx.db.execute(ctx.sql`select count(*)::int as n from reminder_log where appointment_id = ${ctx.demoAppointmentId}`)).rows[0] as { n: number };
    expect(demoLog.n).toBe(0);
  });

  it("lo spostamento genera un nuovo promemoria; la disiscrizione lo blocca", async () => {
    const { sendDueAppointmentReminders } = await import("@/lib/appointment-reminders");
    await ctx.db.execute(ctx.sql`update appointments set starts_at = '2030-03-29T12:00:00Z', ends_at = '2030-03-29T12:30:00Z' where id = ${ctx.appointmentId}`);
    await sendDueAppointmentReminders(new Date("2030-03-28T12:05:00Z"));
    expect(sent.filter(m => m.to[0] === "promemoria-test@example.com")).toHaveLength(2);
    await ctx.db.execute(ctx.sql`update customer_relations set reminders_opt_out_at = now() where id = ${ctx.customerId}`);
    await ctx.db.execute(ctx.sql`update appointments set starts_at = '2030-03-29T14:00:00Z', ends_at = '2030-03-29T14:30:00Z' where id = ${ctx.appointmentId}`);
    await sendDueAppointmentReminders(new Date("2030-03-28T14:05:00Z"));
    expect(sent.filter(m => m.to[0] === "promemoria-test@example.com")).toHaveLength(2);
  });
});
