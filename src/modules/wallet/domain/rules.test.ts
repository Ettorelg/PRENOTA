import { describe, expect, it } from "vitest";
import { balanceAfter, giftCardCode, normalizeCode, packageCoverage, packageUsableError, pickPackage, sessionValue, totalDuration, voucherPaymentError } from "./rules";

const now = new Date("2026-12-17T10:00:00Z");
const base = { active: true, balance: "100.00", expiresAt: null, now, total: "40.00", alreadyPaid: "0", amount: "40.00" };

describe("pagamento con gift card / prepagata", () => {
  it("accetta l'intero conto entro il saldo (riscatto parziale della carta)", () => {
    expect(voucherPaymentError(base)).toBeNull();
    expect(balanceAfter("100.00", "40.00")).toBe("60.00");
  });
  it("vieta il conto diviso", () => expect(voucherPaymentError({ ...base, amount: "20.00" })).toMatch(/dividere/));
  it("vieta l'acconto già registrato nello stesso conto", () => expect(voucherPaymentError({ ...base, alreadyPaid: "10.00", amount: "30.00" })).toMatch(/acconto/));
  it("saldo insufficiente, scaduta, disattivata", () => {
    expect(voucherPaymentError({ ...base, balance: "39.99" })).toMatch(/insufficiente/);
    expect(voucherPaymentError({ ...base, expiresAt: new Date("2026-12-01T00:00:00Z") })).toMatch(/scaduta/);
    expect(voucherPaymentError({ ...base, active: false })).toMatch(/disattivata/);
  });
  it("nessun saldo negativo e nessun errore di arrotondamento", () => {
    expect(() => balanceAfter("10.00", "10.01")).toThrow();
    expect(balanceAfter("0.30", "0.10")).toBe("0.20");
  });
});

describe("pacchetti a sedute", () => {
  const pkg = (id: string, used: number, expires: string, serviceId = "s1") => ({ id, serviceId, sessionsTotal: 5, sessionsUsed: used, expiresAt: new Date(expires) });
  it("verifica servizio, scadenza e sedute residue", () => {
    expect(packageUsableError(pkg("a", 0, "2027-01-01"), "s1", now)).toBeNull();
    expect(packageUsableError(pkg("a", 0, "2027-01-01"), "s2", now)).toMatch(/non copre/);
    expect(packageUsableError(pkg("a", 5, "2027-01-01"), "s1", now)).toMatch(/esaurite/);
    expect(packageUsableError(pkg("a", 1, "2026-12-01"), "s1", now)).toMatch(/scaduto/);
  });
  it("usa il pacchetto valido che scade prima", () => {
    const chosen = pickPackage([pkg("late", 0, "2027-06-01"), pkg("done", 5, "2027-01-01"), pkg("soon", 2, "2027-02-01"), pkg("other", 0, "2026-12-20", "s2")], "s1", now);
    expect(chosen?.id).toBe("soon");
  });
  it("valore seduta: l'ultima prende il resto", () => {
    const values = [0, 1, 2].map(i => Number(sessionValue("100.00", 3, i)));
    expect(values).toEqual([33.33, 33.33, 33.34]);
  });
  it("copre il servizio principale ma non oltre il residuo", () => {
    expect(packageCoverage("30.00", "45.00")).toBe("30.00");
    expect(packageCoverage("30.00", "12.50")).toBe("12.50");
    expect(packageCoverage("30.00", "0")).toBe("0.00");
  });
});

describe("varie", () => {
  it("codice gift card leggibile", () => {
    expect(giftCardCode(() => 0)).toBe("GC-AAAA-AAAA-AAAA");
    expect(giftCardCode()).toMatch(/^GC-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
    expect(new Set(Array.from({ length: 200 }, () => giftCardCode())).size).toBe(200);
    expect(normalizeCode(" gc-ab12 -cd34 ")).toBe("GC-AB12-CD34");
  });
  it("durata totale con servizi in sequenza e in parallelo", () => {
    expect(totalDuration(30, [{ durationMinutes: 20 }, { durationMinutes: 15, addsDuration: false }, { durationMinutes: 10, addsDuration: true }])).toBe(60);
  });
});
