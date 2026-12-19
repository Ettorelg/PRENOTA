package it.alphaprenota.postazione;

import org.json.JSONArray;
import org.json.JSONObject;

import java.math.BigDecimal;
import java.time.Instant;

/**
 * Applicazione ottimistica delle operazioni all'istantanea locale (logica pura, testata su JVM).
 * Non deve mai essere più "permissiva" del server: è solo un'anteprima finché arriva la sync successiva.
 */
public final class LocalApply {
    private LocalApply() {}

    static JSONArray arr(JSONObject snap, String key) throws Exception {
        JSONArray a = snap.optJSONArray(key);
        if (a == null) { a = new JSONArray(); snap.put(key, a); }
        return a;
    }

    static JSONObject find(JSONArray a, String id) {
        if (id == null) return null;
        for (int i = 0; i < a.length(); i++) { JSONObject o = a.optJSONObject(i); if (o != null && id.equals(o.optString("id"))) return o; }
        return null;
    }

    static boolean removeById(JSONArray a, String id) {
        for (int i = 0; i < a.length(); i++) { JSONObject o = a.optJSONObject(i); if (o != null && id.equals(o.optString("id"))) { a.remove(i); return true; } }
        return false;
    }

    /** Totale = prezzo + aggiuntivi + articoli (come il server). */
    public static BigDecimal total(JSONObject a) {
        BigDecimal t = Money.of(a.optString("price"));
        JSONArray ex = a.optJSONArray("extras");
        if (ex != null) for (int i = 0; i < ex.length(); i++) t = t.add(Money.of(ex.optJSONObject(i).optString("price")));
        JSONArray pr = a.optJSONArray("products");
        if (pr != null) for (int i = 0; i < pr.length(); i++) {
            JSONObject p = pr.optJSONObject(i);
            t = t.add(Money.of(p.optString("unitPrice")).multiply(BigDecimal.valueOf(p.optInt("quantity", 1))));
        }
        return t.setScale(2, java.math.RoundingMode.HALF_UP);
    }

    static void recalc(JSONObject a) throws Exception {
        BigDecimal t = total(a), paid = Money.of(a.optString("amountPaid"));
        a.put("total", Money.str(t));
        String st = a.optString("status");
        if (paid.signum() > 0) a.put("paymentStatus", paid.compareTo(t) >= 0 ? "PAID" : "PARTIALLY_PAID");
        else if ("COMPLETED".equals(st)) a.put("paymentStatus", "UNPAID");
    }

    static void setEnd(JSONObject a, int minutes) throws Exception {
        Instant start = Instant.parse(a.getString("startsAt"));
        a.put("durationMinutes", minutes).put("endsAt", start.plusSeconds(minutes * 60L).toString());
    }

    static int duration(JSONObject a) {
        if (a.has("durationMinutes")) return a.optInt("durationMinutes");
        try { return (int) ((Instant.parse(a.getString("endsAt")).toEpochMilli() - Instant.parse(a.getString("startsAt")).toEpochMilli()) / 60000L); } catch (Exception e) { return 30; }
    }

    static JSONObject appt(JSONObject snap, JSONObject d) throws Exception { return find(arr(snap, "appointments"), d.optString("appointmentId")); }

    static JSONObject apptWithLine(JSONObject snap, String listKey, String lineId) throws Exception {
        JSONArray all = arr(snap, "appointments");
        for (int i = 0; i < all.length(); i++) {
            JSONObject a = all.optJSONObject(i);
            JSONArray l = a == null ? null : a.optJSONArray(listKey);
            if (l != null && find(l, lineId) != null) return a;
        }
        return null;
    }

    /** Segna modifiche locali non confermate: la version resta quella del server (expectedVersion solo se nulla è in coda). */
    static void bump(JSONObject a) throws Exception { a.put("local", true); }

    public static void apply(JSONObject snap, String type, JSONObject d, JSONObject result) throws Exception {
        switch (type) {
            case "appointment.status": {
                JSONObject a = appt(snap, d);
                if (a != null) { a.put("status", d.getString("status")); if ("COMPLETED".equals(d.getString("status"))) recalc(a); bump(a); }
                break;
            }
            case "payment.record": {
                JSONObject a = appt(snap, d);
                if (a != null) {
                    BigDecimal paid = Money.of(a.optString("amountPaid")).add(Money.of(d.getString("amount")));
                    a.put("amountPaid", Money.str(paid)).put("status", "COMPLETED");
                    recalc(a); bump(a);
                    a.put("localPaidAt", Instant.now().toString());
                }
                break;
            }
            case "appointment.create": {
                JSONArray all = arr(snap, "appointments");
                if (find(all, d.getString("appointmentId")) != null) return;
                JSONObject svc = find(arr(snap, "services"), d.getString("serviceId"));
                Instant start = Instant.parse(d.getString("startsAt"));
                // v8: con l'animale durata e prezzo seguono la sua taglia (matrice serviceSizes)
                JSONObject pet = d.has("petId") && !d.isNull("petId") ? find(arr(snap, "pets"), d.getString("petId")) : null;
                JSONObject sized = svc == null ? null : Pets.sized(snap.optJSONArray("serviceSizes"), svc, pet == null ? null : pet.optString("size"));
                int minutes = d.has("durationMinutes") && !d.isNull("durationMinutes") ? d.getInt("durationMinutes") : sized == null ? 30 : sized.optInt("durationMinutes", 30);
                String price = sized == null ? "0.00" : sized.optString("price", "0.00");
                JSONObject a = new JSONObject().put("id", d.getString("appointmentId")).put("staffId", d.getString("staffId"))
                        .put("serviceId", d.getString("serviceId")).put("serviceName", svc == null ? "" : svc.optString("name"))
                        .put("startsAt", start.toString()).put("endsAt", start.plusSeconds(minutes * 60L).toString()).put("durationMinutes", minutes)
                        .put("status", "CONFIRMED").put("price", price).put("total", price).put("amountPaid", "0.00")
                        .put("paymentStatus", "UNPAID").put("notes", d.optString("notes")).put("source", "POSTAZIONE").put("local", true)
                        .put("version", 0).put("extras", new JSONArray()).put("products", new JSONArray());
                if (pet != null) a.put("petId", pet.optString("id"));
                if (d.has("customerId")) {
                    JSONObject c = find(arr(snap, "customers"), d.getString("customerId"));
                    a.put("customerId", d.getString("customerId"));
                    if (c != null) a.put("customerName", c.optString("name")).put("customerPhone", c.optString("phone"));
                } else if (d.has("customer")) {
                    JSONObject c = d.getJSONObject("customer");
                    a.put("customerName", c.optString("name")).put("customerPhone", c.optString("phone"));
                }
                JSONArray extras = d.optJSONArray("extras");
                if (extras != null) for (int i = 0; i < extras.length(); i++) {
                    JSONObject x = extras.getJSONObject(i), xs = find(arr(snap, "services"), x.getString("serviceId"));
                    int xm = x.optInt("durationMinutes");
                    a.getJSONArray("extras").put(new JSONObject().put("id", x.optString("extraId", Crypto.uuid())).put("serviceId", x.getString("serviceId")).put("serviceName", xs == null ? "" : xs.optString("name"))
                            .put("durationMinutes", xm).put("price", Money.str(Money.of(x.optString("price")))));
                    minutes += xm;
                }
                if (extras != null && extras.length() > 0) { setEnd(a, minutes); recalc(a); }
                all.put(a);
                break;
            }
            case "appointment.reschedule": {
                JSONObject a = appt(snap, d);
                if (a == null) return;
                int minutes = duration(a);
                a.put("startsAt", Instant.parse(d.getString("startsAt")).toString());
                if (d.has("staffId") && !d.isNull("staffId")) a.put("staffId", d.getString("staffId"));
                setEnd(a, minutes); bump(a);
                // richieste pendenti superate
                JSONArray rr = arr(snap, "rescheduleRequests");
                for (int i = rr.length() - 1; i >= 0; i--) if (a.optString("id").equals(rr.optJSONObject(i).optString("appointmentId"))) rr.remove(i);
                break;
            }
            case "appointment.service": {
                JSONObject a = appt(snap, d);
                JSONObject svc = find(arr(snap, "services"), d.getString("serviceId"));
                if (a == null || svc == null) return;
                int base = result != null && result.has("durationMinutes") ? result.getInt("durationMinutes")
                        : d.has("durationMinutes") && !d.isNull("durationMinutes") ? d.getInt("durationMinutes") : svc.optInt("durationMinutes", 30);
                // durata aggiuntivi che allungano
                int extrasMin = 0; JSONArray ex = a.optJSONArray("extras");
                if (ex != null) for (int i = 0; i < ex.length(); i++) extrasMin += ex.optJSONObject(i).optInt("durationMinutes");
                a.put("serviceId", svc.optString("id")).put("serviceName", svc.optString("name"))
                        .put("price", result != null && result.has("price") ? Money.str(Money.of(result.optString("price"))) : Money.str(Money.of(svc.optString("price"))));
                setEnd(a, base + extrasMin);
                if (result != null && result.has("endsAt")) a.put("endsAt", result.getString("endsAt"));
                recalc(a); bump(a);
                break;
            }
            case "appointment.extra.add": {
                JSONObject a = appt(snap, d);
                JSONObject svc = find(arr(snap, "services"), d.getString("serviceId"));
                if (a == null) return;
                JSONArray ex = a.optJSONArray("extras"); if (ex == null) { ex = new JSONArray(); a.put("extras", ex); }
                String id = d.optString("extraId", result == null ? Crypto.uuid() : result.optString("extraId"));
                if (find(ex, id) != null) return;
                int min = d.optInt("durationMinutes");
                ex.put(new JSONObject().put("id", id).put("serviceId", d.getString("serviceId")).put("serviceName", svc == null ? "" : svc.optString("name"))
                        .put("durationMinutes", min).put("price", Money.str(Money.of(d.optString("price")))));
                if (min > 0) setEnd(a, duration(a) + min);
                recalc(a); bump(a);
                break;
            }
            case "appointment.extra.remove": {
                JSONObject a = apptWithLine(snap, "extras", d.getString("extraId"));
                if (a == null) return;
                JSONArray ex = a.getJSONArray("extras");
                JSONObject x = find(ex, d.getString("extraId"));
                removeById(ex, d.getString("extraId"));
                if (x.optInt("durationMinutes") > 0) setEnd(a, Math.max(5, duration(a) - x.optInt("durationMinutes")));
                recalc(a); bump(a);
                break;
            }
            case "appointment.product.add": {
                JSONObject a = appt(snap, d);
                if (a == null) return;
                JSONArray pr = a.optJSONArray("products"); if (pr == null) { pr = new JSONArray(); a.put("products", pr); }
                String id = d.optString("lineId", result == null ? Crypto.uuid() : result.optString("lineId"));
                if (find(pr, id) != null) return;
                JSONObject line = new JSONObject().put("id", id).put("quantity", d.optInt("quantity", 1));
                if (d.has("productId") && !d.isNull("productId")) {
                    JSONObject p = findProduct(snap, d.getString("productId"));
                    line.put("productId", d.getString("productId")).put("description", p == null ? "Articolo" : p.optString("name"))
                            .put("unitPrice", p == null ? "0.00" : Money.str(Money.of(p.optString("salePrice"))));
                    if (p != null) p.put("stock", p.optInt("stock") - d.optInt("quantity", 1));
                } else {
                    line.put("productId", JSONObject.NULL).put("description", d.optString("description")).put("unitPrice", Money.str(Money.of(d.optString("unitPrice"))));
                }
                pr.put(line);
                recalc(a); bump(a);
                break;
            }
            case "appointment.product.remove": {
                JSONObject a = apptWithLine(snap, "products", d.getString("lineId"));
                if (a == null) return;
                JSONArray pr = a.getJSONArray("products");
                JSONObject line = find(pr, d.getString("lineId"));
                if (!line.isNull("productId")) {
                    JSONObject p = findProduct(snap, line.optString("productId"));
                    if (p != null) p.put("stock", p.optInt("stock") + line.optInt("quantity", 1));
                }
                removeById(pr, d.getString("lineId"));
                recalc(a); bump(a);
                break;
            }
            case "appointment.price": {
                JSONObject a = appt(snap, d);
                if (a != null) { a.put("price", Money.str(Money.of(d.optString("price")))); recalc(a); bump(a); }
                break;
            }
            case "reschedule.approve": {
                JSONArray rr = arr(snap, "rescheduleRequests");
                JSONObject r = find(rr, d.getString("requestId"));
                if (r == null) return;
                JSONObject a = find(arr(snap, "appointments"), r.optString("appointmentId"));
                if (a != null) {
                    a.put("startsAt", r.optString("proposedStartsAt")).put("endsAt", r.optString("proposedEndsAt"));
                    if (!r.optString("proposedStaffId").isEmpty()) a.put("staffId", r.optString("proposedStaffId"));
                    bump(a);
                }
                removeById(rr, d.getString("requestId"));
                break;
            }
            case "reschedule.reject":
                removeById(arr(snap, "rescheduleRequests"), d.getString("requestId"));
                break;
            case "waitlist.remove":
                removeById(arr(snap, "waitlist"), d.getString("entryId"));
                break;
            case "staff.absence.add": {
                JSONArray ab = arr(snap, "absences");
                String id = d.has("absenceId") ? d.getString("absenceId") : result != null ? result.optString("absenceId") : Crypto.uuid();
                if (find(ab, id) != null) return;
                ab.put(new JSONObject().put("id", id).put("staffId", d.getString("staffId")).put("startsAt", d.getString("startsAt"))
                        .put("endsAt", d.getString("endsAt")).put("reason", d.optString("reason")).put("local", true));
                break;
            }
            case "customer.update": {
                JSONObject c = find(arr(snap, "customers"), d.getString("customerId"));
                if (c == null) return;
                for (String k : new String[]{"name", "phone", "email", "notes", "alert"}) if (d.has(k)) c.put(k, d.isNull(k) ? "" : "email".equals(k) ? d.getString(k).toLowerCase(java.util.Locale.ROOT) : d.getString(k));
                if (d.has("name")) {
                    JSONArray all = arr(snap, "appointments");
                    for (int i = 0; i < all.length(); i++) { JSONObject a = all.optJSONObject(i); if (c.optString("id").equals(a.optString("customerId"))) a.put("customerName", c.optString("name")); }
                }
                break;
            }
            case "fidelity.redeem": {
                JSONObject c = find(arr(snap, "customers"), d.getString("customerId"));
                JSONObject rule = find(fidelityRules(snap), d.getString("ruleId"));
                if (c != null && rule != null) c.put("points", c.optInt("points") - rule.optInt("points"));
                break;
            }
            case "stock.move": {
                JSONObject p = findProduct(snap, d.getString("productId"));
                if (p == null) return;
                String reason = d.getString("reason"); int q = d.optInt("quantity");
                int stock = result != null && result.has("stock") ? result.getInt("stock")
                        : "CARICO".equals(reason) ? p.optInt("stock") + q : "RETTIFICA".equals(reason) ? q : p.optInt("stock") - q;
                p.put("stock", stock);
                break;
            }
            case "sale.quick": {
                // v10 vendita al banco: scarico locale degli articoli di magazzino (il server ricontrolla la giacenza)
                JSONArray lines = d.optJSONArray("lines");
                if (lines != null) for (int i = 0; i < lines.length(); i++) {
                    JSONObject l = lines.optJSONObject(i);
                    if (l == null || l.isNull("productId") || l.optString("productId").isEmpty()) continue;
                    JSONObject p = findProduct(snap, l.optString("productId"));
                    if (p != null) p.put("stock", p.optInt("stock") - l.optInt("quantity", 1));
                }
                // v11: la vendita compare subito nello storico (in attesa di conferma); la sync la sostituisce con quella del server
                if (d.has("saleId") && find(arr(snap, "counterSales"), d.optString("saleId")) == null) {
                    JSONObject c = d.optString("customerId").isEmpty() ? null : find(arr(snap, "customers"), d.optString("customerId"));
                    JSONArray cs = arr(snap, "counterSales"), copy = new JSONArray().put(new JSONObject().put("id", d.getString("saleId")).put("total", d.optString("total", "0.00"))
                            .put("method", d.optString("method")).put("customerId", c == null ? JSONObject.NULL : c.optString("id")).put("customerName", c == null ? JSONObject.NULL : c.optString("name"))
                            .put("createdAt", Instant.now().toString()).put("voidedAt", JSONObject.NULL).put("lines", lines == null ? new JSONArray() : new JSONArray(lines.toString())).put("local", true));
                    for (int i = 0; i < cs.length(); i++) copy.put(cs.get(i));
                    snap.put("counterSales", copy);
                }
                break;
            }
            case "sale.void": {
                // v11 storno vendita: solo dopo la conferma del server (operazione online): giacenza ricaricata, vendita marcata stornata
                JSONObject sale = find(arr(snap, "counterSales"), d.optString("saleId"));
                if (sale == null || (!sale.isNull("voidedAt") && !sale.optString("voidedAt").isEmpty())) return;
                sale.put("voidedAt", Instant.now().toString()).put("voidReason", d.optString("reason"));
                JSONArray lines = sale.optJSONArray("lines");
                if (lines != null) for (int i = 0; i < lines.length(); i++) {
                    JSONObject l = lines.optJSONObject(i);
                    if (l == null || l.isNull("productId") || l.optString("productId").isEmpty()) continue;
                    JSONObject p = findProduct(snap, l.optString("productId"));
                    if (p != null) p.put("stock", p.optInt("stock") + l.optInt("quantity", 1));
                }
                JSONObject c = sale.isNull("customerId") ? null : find(arr(snap, "customers"), sale.optString("customerId"));
                if (c != null && sale.optInt("fidelityPoints") > 0) c.put("points", Math.max(0, c.optInt("points") - sale.optInt("fidelityPoints")));
                break;
            }
            case "product.create": {
                JSONObject inv = inventory(snap);
                JSONArray ps = arr(inv, "products");
                String id = d.has("productId") ? d.getString("productId") : result != null ? result.optString("productId") : Crypto.uuid();
                if (find(ps, id) != null) return;
                ps.put(new JSONObject().put("id", id).put("categoryId", d.optString("categoryId")).put("name", d.optString("name")).put("sku", d.optString("sku"))
                        .put("salePrice", Money.str(Money.of(d.optString("price")))).put("stock", d.optInt("stock")).put("minimumStock", d.optInt("minimum")));
                break;
            }
            case "product.category.create": {
                JSONArray cs = arr(inventory(snap), "categories");
                String id = d.has("categoryId") ? d.getString("categoryId") : result != null ? result.optString("categoryId") : Crypto.uuid();
                if (find(cs, id) == null) cs.put(new JSONObject().put("id", id).put("name", d.optString("name")));
                break;
            }
            case "category.create": {
                JSONArray cs = arr(snap, "serviceCategories");
                String id = d.has("categoryId") ? d.getString("categoryId") : result != null ? result.optString("categoryId") : Crypto.uuid();
                if (find(cs, id) == null) cs.put(new JSONObject().put("id", id).put("name", d.optString("name")).put("sortOrder", cs.length()).put("active", true));
                break;
            }
            case "service.create":
            case "service.update": {
                JSONArray ss = arr(snap, "services");
                String id = d.has("serviceId") ? d.getString("serviceId") : result != null ? result.optString("serviceId") : Crypto.uuid();
                JSONObject svc = find(ss, id);
                if (svc == null) { svc = new JSONObject().put("id", id).put("active", true); ss.put(svc); }
                JSONObject cat = find(arr(snap, "serviceCategories"), d.optString("categoryId"));
                svc.put("categoryId", d.optString("categoryId")).put("category", cat == null ? "" : cat.optString("name"))
                        .put("name", d.optString("name")).put("description", d.optString("description"))
                        .put("durationMinutes", d.optInt("durationMinutes", 30)).put("price", Money.str(Money.of(d.optString("price"))))
                        .put("repeatPrice", d.has("repeatPrice") && !d.isNull("repeatPrice") ? Money.str(Money.of(d.optString("repeatPrice"))) : JSONObject.NULL)
                        .put("repeatPriceEnabled", d.optBoolean("repeatPriceEnabled", false))
                        .put("repeatDurationMinutes", d.has("repeatDurationMinutes") && !d.isNull("repeatDurationMinutes") ? (Object) d.getInt("repeatDurationMinutes") : JSONObject.NULL)
                        .put("onlineBookable", d.optBoolean("onlineBookable", true)).put("capacity", d.optInt("capacity", 1))
                        .put("waitlistEnabled", d.optBoolean("waitlistEnabled", false)).put("waitlistConfirmationMinutes", d.optInt("waitlistConfirmationMinutes", 120))
                        .put("addsDuration", d.optBoolean("addsDuration", true)).put("additionalServiceMode", d.optString("additionalServiceMode", "ALL"))
                        .put("compatibleServiceIds", d.optJSONArray("compatibleServiceIds") == null ? new JSONArray() : d.getJSONArray("compatibleServiceIds"));
                break;
            }
            case "service.delete": {
                JSONObject svc = find(arr(snap, "services"), d.getString("serviceId"));
                if (svc != null) svc.put("active", false);
                JSONArray ss = arr(snap, "staffServices");
                for (int i = ss.length() - 1; i >= 0; i--) if (d.getString("serviceId").equals(ss.optJSONObject(i).optString("serviceId"))) ss.remove(i);
                break;
            }
            case "staff.create": {
                JSONArray st = arr(snap, "staff");
                String id = d.has("staffId") ? d.getString("staffId") : result != null ? result.optString("staffId") : Crypto.uuid();
                if (find(st, id) == null) st.put(new JSONObject().put("id", id).put("name", d.optString("name")).put("title", d.optString("title")).put("active", true));
                break;
            }
            case "staff.update": {
                JSONObject s = find(arr(snap, "staff"), d.getString("staffId"));
                if (s != null) s.put("name", d.optString("name")).put("title", d.optString("title"));
                break;
            }
            case "staff.delete": {
                String id = d.getString("staffId");
                JSONObject s = find(arr(snap, "staff"), id);
                if (s != null) s.put("active", false);
                for (String k : new String[]{"staffServices", "workingHours"}) {
                    JSONArray l = arr(snap, k);
                    for (int i = l.length() - 1; i >= 0; i--) if (id.equals(l.optJSONObject(i).optString("staffId"))) l.remove(i);
                }
                break;
            }
            case "staff.service.assign": {
                JSONArray ss = arr(snap, "staffServices");
                if (!hasAssignment(ss, d.getString("staffId"), d.getString("serviceId")))
                    ss.put(new JSONObject().put("staffId", d.getString("staffId")).put("serviceId", d.getString("serviceId")));
                break;
            }
            case "staff.service.remove": {
                JSONArray ss = arr(snap, "staffServices");
                for (int i = ss.length() - 1; i >= 0; i--) {
                    JSONObject x = ss.optJSONObject(i);
                    if (d.getString("staffId").equals(x.optString("staffId")) && d.getString("serviceId").equals(x.optString("serviceId"))) ss.remove(i);
                }
                break;
            }
            case "hours.set": {
                JSONArray wh = arr(snap, "workingHours");
                String staff = d.getString("staffId"); int wd = d.getInt("weekday");
                for (int i = wh.length() - 1; i >= 0; i--) { JSONObject x = wh.optJSONObject(i); if (staff.equals(x.optString("staffId")) && x.optInt("weekday") == wd) wh.remove(i); }
                JSONArray shifts = d.optJSONArray("shifts");
                if (shifts != null) for (int i = 0; i < shifts.length(); i++) {
                    JSONObject sh = shifts.getJSONObject(i);
                    wh.put(new JSONObject().put("id", Crypto.uuid()).put("staffId", staff).put("weekday", wd)
                            .put("startMinutes", minutes(sh.getString("start"))).put("endMinutes", minutes(sh.getString("end"))));
                }
                break;
            }
            case "appointment.series.cancel":
                removeById(arr(snap, "serviceOccurrences"), d.getString("occurrenceId"));
                break;
            // ---- v4 ----
            case "appointment.note": {
                JSONObject a = appt(snap, d);
                String note = d.optString("note").trim();
                if (a != null && !note.isEmpty()) {
                    String prev = a.isNull("notes") ? "" : a.optString("notes");
                    a.put("notes", result != null && result.has("notes") ? result.optString("notes") : prev.isEmpty() ? note : prev + "\n" + note);
                    bump(a);
                }
                break;
            }
            case "customer.reminders": {
                JSONObject c = find(arr(snap, "customers"), d.getString("customerId"));
                if (c != null) c.put("remindersOptOut", d.getBoolean("optOut"));
                break;
            }
            case "reminders.settings": {
                JSONObject r = snap.optJSONObject("reminders");
                if (r == null) { r = new JSONObject(); snap.put("reminders", r); }
                JSONObject s = new JSONObject(d.toString());
                s.getJSONObject("channels").put("SMS", false);
                r.put("settings", s);
                break;
            }
            // ---- v3 ----
            case "fidelity.settings": {
                JSONObject f = fidelity(snap);
                f.put("settings", new JSONObject().put("awardMode", d.optString("awardMode")).put("spendCents", Math.round(d.optDouble("spendEuros") * 100))
                        .put("pointsAward", d.optInt("pointsAward")).put("pointsValidityMonths", d.optInt("pointsValidityMonths")).put("allowRewardStacking", d.optBoolean("allowRewardStacking")));
                break;
            }
            case "fidelity.rule.create": {
                JSONArray rules = arr(fidelity(snap), "rules");
                String id = d.has("ruleId") ? d.getString("ruleId") : result != null ? result.optString("ruleId") : Crypto.uuid();
                if (find(rules, id) != null) return;
                String t = d.optString("type");
                long value = "DISCOUNT_EUR".equals(t) ? Math.round(d.optDouble("value", 0) * 100) : "FREE_SERVICE".equals(t) ? 0 : Math.round(d.optDouble("value", 0));
                JSONObject r = new JSONObject().put("id", id).put("points", d.optInt("points")).put("type", t).put("value", value).put("serviceId", "FREE_SERVICE".equals(t) ? d.optString("serviceId") : JSONObject.NULL);
                int at = rules.length();
                for (int i = 0; i < rules.length(); i++) if (rules.optJSONObject(i).optInt("points") > r.optInt("points")) { at = i; break; }
                insertAt(rules, at, r);
                break;
            }
            case "fidelity.rule.delete":
                removeById(arr(fidelity(snap), "rules"), d.getString("ruleId"));
                break;
            case "promotion.create": {
                JSONArray ps = arr(fidelity(snap), "promotions");
                String id = d.has("promotionId") ? d.getString("promotionId") : result != null ? result.optString("promotionId") : Crypto.uuid();
                if (find(ps, id) == null) ps.put(new JSONObject().put("id", id).put("serviceId", d.optString("serviceId")).put("discountPercent", d.optInt("discountPercent")).put("startsAt", d.optString("startsAt")).put("endsAt", d.optString("endsAt")));
                break;
            }
            case "promotion.delete":
                removeById(arr(fidelity(snap), "promotions"), d.getString("promotionId"));
                break;
            case "inventory.link.product": {
                JSONArray ls = arr(inventory(snap), "productServices");
                for (int i = 0; i < ls.length(); i++) { JSONObject l = ls.optJSONObject(i); if (d.optString("productId").equals(l.optString("productId")) && d.optString("serviceId").equals(l.optString("serviceId"))) { l.put("quantity", d.optInt("quantity")); return; } }
                ls.put(new JSONObject().put("productId", d.optString("productId")).put("serviceId", d.optString("serviceId")).put("quantity", d.optInt("quantity")));
                break;
            }
            case "inventory.link.category": {
                boolean toService = d.has("serviceId") && !d.isNull("serviceId");
                String key = toService ? "categoryServices" : "categoryServiceCategories", field = toService ? "serviceId" : "serviceCategoryId";
                JSONArray ls = arr(inventory(snap), key);
                for (int i = 0; i < ls.length(); i++) { JSONObject l = ls.optJSONObject(i); if (d.optString("inventoryCategoryId").equals(l.optString("inventoryCategoryId")) && d.optString(field).equals(l.optString(field))) return; }
                ls.put(new JSONObject().put("inventoryCategoryId", d.optString("inventoryCategoryId")).put(field, d.optString(field)));
                break;
            }
            // ---- v5: configurazione ----
            case "fiscal.settings": {
                JSONObject f = snap.optJSONObject("fiscal");
                if (f == null) { f = new JSONObject().put("closings", new JSONArray()); snap.put("fiscal", f); }
                String model = d.optString("model");
                f.put("model", model.isEmpty() || d.isNull("model") ? JSONObject.NULL : model)
                        .put("host", d.isNull("host") ? "" : d.optString("host").trim()).put("port", d.optInt("port", 80))
                        .put("vatCode", d.optString("vatCode", "1").trim()).put("verified", d.optBoolean("verified"));
                break;
            }
            case "business.modules": {
                JSONObject mo = snap.optJSONObject("modules");
                if (mo == null) { mo = new JSONObject(); snap.put("modules", mo); }
                JSONArray on = d.optJSONArray("modules");
                mo.put("enabled", on == null ? new JSONArray() : new JSONArray(on.toString()));
                if (d.has("businessType") && !d.isNull("businessType")) mo.put("businessType", d.optString("businessType"));
                boolean inv = false;
                if (on != null) for (int i = 0; i < on.length(); i++) if ("INVENTORY".equals(on.optString(i))) inv = true;
                inventory(snap).put("enabled", inv);
                break;
            }
            case "business.profile": {
                JSONObject p = snap.optJSONObject("profile");
                if (p == null) { p = new JSONObject(); snap.put("profile", p); }
                for (String k : new String[]{"name", "address", "city", "postalCode", "phone", "email", "description", "website", "instagram", "logoKey", "coverKey"}) {
                    String v = d.isNull(k) ? "" : d.optString(k).trim();
                    p.put(k, v.isEmpty() && !"name".equals(k) ? JSONObject.NULL : v);
                }
                p.put("galleryKeys", d.optJSONArray("galleryKeys") == null ? new JSONArray() : new JSONArray(d.getJSONArray("galleryKeys").toString()));
                JSONObject b = snap.optJSONObject("business");
                if (b != null) b.put("name", d.optString("name")).put("address", p.opt("address")).put("phone", p.opt("phone"));
                break;
            }
            // ---- v8: animali, taglie, pensione ----
            case "pet.save": {
                JSONObject nc = d.optJSONObject("newCustomer");
                String customerId = nc != null ? nc.getString("id") : d.getString("customerId");
                if (nc != null && find(arr(snap, "customers"), customerId) == null)
                    arr(snap, "customers").put(new JSONObject().put("id", customerId).put("name", nc.optString("name")).put("phone", nc.optString("phone")).put("email", nc.opt("email")).put("points", 0).put("local", true));
                JSONArray pets = arr(snap, "pets");
                JSONObject p = find(pets, d.getString("petId"));
                if (p == null) { p = new JSONObject().put("id", d.getString("petId")).put("active", true).put("local", true); pets.put(p); }
                p.put("customerId", customerId);
                for (String k : new String[]{"name", "species", "breed", "size", "weightKg", "sex", "birthDate", "coatType", "microchip", "behaviourNotes", "alert", "vaccinationDate", "antiparasiticDate", "recallWeeks"})
                    p.put(k, d.has(k) && !"".equals(d.opt(k)) ? d.opt(k) : JSONObject.NULL);
                if (!d.has("species")) p.put("species", "DOG");
                if (!d.has("size")) p.put("size", "MEDIUM");
                break;
            }
            case "pet.active": {
                JSONObject p = find(arr(snap, "pets"), d.getString("petId"));
                if (p != null) p.put("active", d.getBoolean("active"));
                break;
            }
            case "service.sizes": {
                JSONArray all = arr(snap, "serviceSizes"), keep = new JSONArray();
                for (int i = 0; i < all.length(); i++) if (!d.getString("serviceId").equals(all.getJSONObject(i).optString("serviceId"))) keep.put(all.get(i));
                JSONArray sizes = d.optJSONArray("sizes");
                if (sizes != null) for (int i = 0; i < sizes.length(); i++) keep.put(new JSONObject(sizes.getJSONObject(i).toString()).put("serviceId", d.getString("serviceId")));
                snap.put("serviceSizes", keep);
                break;
            }
            case "boarding.stay.create": {
                JSONObject b = snap.optJSONObject("boarding");
                if (b == null) break;
                JSONArray stays = arr(b, "stays");
                if (find(stays, d.getString("stayId")) != null) break;
                JSONObject pet = find(arr(snap, "pets"), d.getString("petId")), c = find(arr(snap, "customers"), d.getString("customerId"));
                long nights = java.time.temporal.ChronoUnit.DAYS.between(java.time.LocalDate.parse(d.getString("checkIn")), java.time.LocalDate.parse(d.getString("checkOut")));
                JSONObject st = b.optJSONObject("settings");
                BigDecimal daily = Money.of(st == null ? "0" : st.optString("dailyPrice", "0"));
                stays.put(new JSONObject().put("id", d.getString("stayId")).put("customerId", d.getString("customerId")).put("ownerName", c == null ? "" : c.optString("name")).put("petId", d.getString("petId"))
                        .put("petName", pet == null ? "" : pet.optString("name")).put("species", pet == null ? "DOG" : pet.optString("species")).put("size", pet == null ? "MEDIUM" : pet.optString("size"))
                        .put("checkIn", d.getString("checkIn")).put("checkOut", d.getString("checkOut")).put("nights", nights).put("status", d.optString("status", "CONFIRMED"))
                        .put("dailyPrice", Money.str(daily)).put("total", Money.str(daily.multiply(BigDecimal.valueOf(nights)))).put("notes", d.opt("notes")).put("source", "STATION").put("local", true));
                break;
            }
            case "boarding.stay.status": {
                JSONObject b = snap.optJSONObject("boarding");
                JSONObject st = b == null ? null : find(arr(b, "stays"), d.getString("stayId"));
                if (st != null) st.put("status", d.getString("status"));
                break;
            }
            case "consent.sign": {
                if (d.has("appointmentId")) { JSONObject a = appt(snap, d); if (a != null) a.put("consentSigned", true); }
                break;
            }
            default:
                break; // customer.merge, series.create, fiscal.receipt, reschedule.propose, promotion.send: nessuna anteprima locale
        }
    }

    public static int minutes(String hhmm) { String[] p = hhmm.split(":"); return Integer.parseInt(p[0]) * 60 + Integer.parseInt(p[1]); }

    static boolean hasAssignment(JSONArray ss, String staff, String service) {
        for (int i = 0; i < ss.length(); i++) { JSONObject x = ss.optJSONObject(i); if (staff.equals(x.optString("staffId")) && service.equals(x.optString("serviceId"))) return true; }
        return false;
    }

    static JSONObject inventory(JSONObject snap) throws Exception {
        JSONObject inv = snap.optJSONObject("inventory");
        if (inv == null) { inv = new JSONObject().put("enabled", false).put("categories", new JSONArray()).put("products", new JSONArray()); snap.put("inventory", inv); }
        return inv;
    }

    static JSONObject findProduct(JSONObject snap, String id) throws Exception { return find(arr(inventory(snap), "products"), id); }

    static JSONObject fidelity(JSONObject snap) throws Exception {
        JSONObject f = snap.optJSONObject("fidelity");
        if (f == null) { f = new JSONObject().put("settings", JSONObject.NULL).put("rules", new JSONArray()).put("promotions", new JSONArray()); snap.put("fidelity", f); }
        return f;
    }

    static void insertAt(JSONArray a, int index, Object value) throws Exception {
        a.put(value);
        for (int i = a.length() - 1; i > index; i--) a.put(i, a.get(i - 1));
        a.put(index, value);
    }

    static JSONArray fidelityRules(JSONObject snap) {
        JSONObject f = snap.optJSONObject("fidelity");
        JSONArray r = f == null ? null : f.optJSONArray("rules");
        return r == null ? new JSONArray() : r;
    }
}
