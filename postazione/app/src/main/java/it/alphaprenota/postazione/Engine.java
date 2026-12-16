package it.alphaprenota.postazione;

import android.content.Context;
import android.content.pm.PackageManager;
import android.os.Handler;
import android.os.Looper;

import org.json.JSONArray;
import org.json.JSONObject;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Stato applicativo: attivazione, lease, sincronizzazione, outbox, operatore, fiscale. */
public final class Engine {
    public static final String DEFAULT_BASE_URL = "https://prenota.alphasystemsrl.it";
    public static final long SYNC_INTERVAL_MS = 60_000L;
    public static final String DCR13_PACKAGE = "com.apesse.d1.fiscal_core";

    public interface Callback<T> { void done(T value, Exception error); }

    private static Engine instance;

    public static synchronized Engine get(Context c) {
        if (instance == null) instance = new Engine(c.getApplicationContext());
        return instance;
    }

    public final Context context;
    public final Db db;
    private final ExecutorService io = Executors.newSingleThreadExecutor();
    private final ExecutorService fiscalIo = Executors.newSingleThreadExecutor();
    private final Handler main = new Handler(Looper.getMainLooper());
    private final List<Runnable> listeners = new ArrayList<>();

    private JSONObject snapshot;
    private LeaseVerifier.Lease lease;
    public volatile String leaseError;
    public volatile boolean online, syncing;
    public volatile long lastSyncAt;
    public volatile String lastSyncError;
    private JSONObject operator;
    private boolean loopStarted;
    private final Runnable tick = new Runnable() { public void run() { refreshLease(); syncAsync(null); main.postDelayed(this, SYNC_INTERVAL_MS); } };

    private Engine(Context c) {
        context = c;
        db = new Db(c);
        try { String s = db.get("snapshot"); snapshot = s == null ? null : new JSONObject(s); } catch (Exception e) { snapshot = null; }
        if (snapshot != null) replayPending();
        refreshLease();
    }

    // ------------------------------------------------------------ listeners
    public void addListener(Runnable r) { listeners.add(r); }
    public void removeListener(Runnable r) { listeners.remove(r); }
    private void notifyChanged() { main.post(() -> { for (Runnable r : new ArrayList<>(listeners)) r.run(); }); }
    private <T> void deliver(Callback<T> cb, T v, Exception e) { if (cb != null) main.post(() -> cb.done(v, e)); }

    // ------------------------------------------------------------ attivazione
    public boolean activated() { return db.get("device_id") != null && db.get("lease_public_key") != null; }
    public String baseUrl() { String b = db.get("base_url"); return b == null ? DEFAULT_BASE_URL : b; }
    public String deviceId() { return db.get("device_id"); }
    public String businessId() { return db.get("business_id"); }
    public String businessName() {
        JSONObject b = snapshot == null ? null : snapshot.optJSONObject("business");
        if (b != null && !b.optString("name").isEmpty()) return b.optString("name");
        String n = db.get("business_name"); return n == null ? "" : n;
    }

    /**
     * deviceId e credenziale vengono generati una volta e salvati (credenziale cifrata) PRIMA della richiesta:
     * ripetere l'attivazione dopo un errore di rete riusa gli stessi valori (richiesta idempotente lato server).
     */
    public void activate(String baseUrl, String code, String name, Callback<Void> cb) {
        io.execute(() -> {
            try {
                String url = baseUrl == null || baseUrl.trim().isEmpty() ? DEFAULT_BASE_URL : baseUrl.trim();
                String deviceId = db.get("pending_device_id"), sealed = db.get("pending_credential");
                if (deviceId == null || sealed == null) {
                    deviceId = Crypto.uuid();
                    sealed = SecureStore.seal(Crypto.newCredential());
                    db.put("pending_device_id", deviceId);
                    db.put("pending_credential", sealed);
                }
                String credential = SecureStore.open(sealed);
                JSONObject body = new JSONObject().put("code", code.trim().toUpperCase(java.util.Locale.ROOT)).put("deviceId", deviceId)
                        .put("credential", credential).put("name", name.trim()).put("platform", "android");
                JSONObject r = Api.call(url, "POST", "/api/postazioni/attiva", null, body);
                String returnedDevice = r.optString("deviceId", deviceId);
                if (!deviceId.equals(returnedDevice)) throw new Exception("Risposta di attivazione per un altro dispositivo");
                String key = r.getString("leasePublicKey"), business = r.getString("businessId");
                JSONObject leaseJson = r.getJSONObject("lease");
                long now = System.currentTimeMillis();
                LeaseVerifier.verify(leaseJson, key, deviceId, business, now, 0);
                db.put("base_url", url);
                db.put("credential", sealed);
                db.put("business_id", business);
                db.put("business_name", r.optString("businessName"));
                db.put("lease", leaseJson.toString());
                db.put("clock_max", String.valueOf(now));
                db.put("device_name", name.trim());
                db.put("lease_public_key", key);
                db.put("device_id", deviceId); // ultimo: segna l'attivazione come completa
                db.put("pending_device_id", null);
                db.put("pending_credential", null);
                refreshLease();
                deliver(cb, null, null);
                syncAsync(null);
            } catch (Exception e) {
                deliver(cb, null, e);
            }
        });
    }

    private String bearer() throws Exception { return deviceId() + "." + SecureStore.open(db.get("credential")); }

    private void wipe() {
        db.wipe();
        SecureStore.destroy();
        synchronized (this) { snapshot = null; lease = null; operator = null; }
        leaseError = "Postazione revocata";
        notifyChanged();
    }

    // ------------------------------------------------------------ lease
    private long clockMax() { try { return Long.parseLong(db.get("clock_max")); } catch (Exception e) { return 0; } }

    public synchronized void refreshLease() {
        if (!activated()) { lease = null; leaseError = null; return; }
        try {
            long now = System.currentTimeMillis();
            lease = LeaseVerifier.verify(new JSONObject(db.get("lease")), db.get("lease_public_key"), deviceId(), businessId(), now, clockMax());
            if (now > clockMax()) db.put("clock_max", String.valueOf(now));
            leaseError = null;
        } catch (Exception e) {
            lease = null;
            leaseError = e.getMessage();
        }
    }

    public synchronized boolean leaseValid() { refreshLease(); return lease != null; }

    // ------------------------------------------------------------ sync
    public void startLoop() { if (!loopStarted) { loopStarted = true; main.post(tick); } }

    public void syncAsync(Callback<Void> cb) {
        if (!activated()) return;
        io.execute(() -> {
            syncing = true; notifyChanged();
            Exception err = null;
            try { syncNow(); online = true; lastSyncError = null; lastSyncAt = System.currentTimeMillis(); }
            catch (Api.HttpError h) {
                err = h; online = true; lastSyncError = h.getMessage();
                if (h.revoked()) wipe();
            } catch (Exception e) { err = e; online = false; lastSyncError = e.getMessage(); }
            syncing = false; notifyChanged();
            deliver(cb, null, err);
        });
    }

    private void syncNow() throws Exception {
        flushOutbox();
        String url = baseUrl(), auth = bearer();
        JSONObject st = Api.call(url, "GET", "/api/postazioni/stato", auth, null);
        observeServerTime(st.optString("serverTime"));
        if (st.has("lease")) {
            JSONObject newLease = st.getJSONObject("lease");
            // verifica prima di sostituire: un lease non valido non sovrascrive quello buono
            LeaseVerifier.verify(newLease, db.get("lease_public_key"), deviceId(), businessId(), System.currentTimeMillis(), clockMax());
            db.put("lease", newLease.toString());
        }
        if (!st.optString("businessName").isEmpty()) db.put("business_name", st.optString("businessName"));
        refreshLease();
        JSONObject snap = Api.call(url, "GET", "/api/postazioni/sync", auth, null);
        observeServerTime(snap.optString("serverTime"));
        db.put("snapshot", snap.toString());
        synchronized (this) { snapshot = snap; replayPending(); reloadOperator(); }
        // operazioni accodate durante il download
        flushOutbox();
    }

    private void observeServerTime(String iso) {
        try { long t = Instant.parse(iso).toEpochMilli(); if (t > clockMax()) db.put("clock_max", String.valueOf(t)); } catch (Exception ignored) {}
    }

    private void flushOutbox() throws Exception {
        final String url = baseUrl(), auth = bearer();
        final Exception[] httpError = {null};
        Outbox.Result r = Outbox.flush(db, body -> {
            try { return Api.call(url, "POST", "/api/postazioni/operazioni", auth, body); }
            catch (Api.HttpError h) { if (h.status == 401 || h.status == 403) httpError[0] = h; throw h; }
        });
        if (httpError[0] != null) throw httpError[0];
        if (r.failed > 0) notifyChanged();
    }

    public int pendingOps() { return db.pendingCount(); }

    // ------------------------------------------------------------ snapshot
    public synchronized JSONObject snapshot() { return snapshot; }
    public synchronized boolean hasSnapshot() { return snapshot != null; }

    public synchronized JSONArray list(String key) {
        JSONArray a = snapshot == null ? null : snapshot.optJSONArray(key);
        return a == null ? new JSONArray() : a;
    }

    public ZoneId zone() {
        try { return ZoneId.of(snapshot.getJSONObject("business").getString("timezone")); } catch (Exception e) { return ZoneId.of("Europe/Rome"); }
    }

    public synchronized JSONObject find(String key, String id) {
        JSONArray a = list(key);
        for (int i = 0; i < a.length(); i++) { JSONObject o = a.optJSONObject(i); if (o != null && id != null && id.equals(o.optString("id"))) return o; }
        return null;
    }

    public synchronized List<JSONObject> appointmentsOn(LocalDate day) {
        List<JSONObject> out = new ArrayList<>();
        JSONArray a = list("appointments");
        ZoneId z = zone();
        for (int i = 0; i < a.length(); i++) {
            JSONObject o = a.optJSONObject(i);
            try { if (Instant.parse(o.getString("startsAt")).atZone(z).toLocalDate().equals(day)) out.add(o); } catch (Exception ignored) {}
        }
        return out;
    }

    public List<JSONObject> activeStaff() {
        List<JSONObject> out = new ArrayList<>(); JSONArray a = list("staff");
        for (int i = 0; i < a.length(); i++) { JSONObject s = a.optJSONObject(i); if (s != null && s.optBoolean("active", true)) out.add(s); }
        return out;
    }

    public List<JSONObject> activeServices() {
        List<JSONObject> out = new ArrayList<>(); JSONArray a = list("services");
        for (int i = 0; i < a.length(); i++) { JSONObject s = a.optJSONObject(i); if (s != null && s.optBoolean("active", true)) out.add(s); }
        return out;
    }

    // ------------------------------------------------------------ operatore e permessi
    public synchronized JSONObject operator() { return operator; }
    public synchronized void login(JSONObject op) { operator = op; notifyChanged(); }
    public synchronized void lock() { operator = null; notifyChanged(); }

    private void reloadOperator() {
        if (operator == null) return;
        JSONObject fresh = find("operators", operator.optString("id"));
        operator = fresh; // operatore rimosso in dashboard = sessione chiusa
    }

    public synchronized boolean can(String permission) {
        if (operator == null || lease == null) return false;
        if (!lease.permissions.isEmpty() && !lease.permissions.contains(permission)) return false;
        if (operator.optBoolean("admin")) return true;
        JSONArray p = operator.optJSONArray("permissions");
        if (p != null) for (int i = 0; i < p.length(); i++) if (permission.equals(p.optString(i))) return true;
        return false;
    }

    public synchronized boolean isAdmin() { return operator != null && operator.optBoolean("admin"); }

    /** Verifica PIN (PBKDF2, lenta) su thread di lavoro. */
    public void checkPin(JSONObject op, String pin, Callback<Boolean> cb) {
        io.execute(() -> deliver(cb, Crypto.verifyPin(pin, op.optString("pinSalt"), op.optString("pinHash"), op.optInt("iterations")), null));
    }

    // ------------------------------------------------------------ operazioni
    /** Accoda un'operazione, la applica subito alla cache locale e prova a inviarla. */
    public String enqueue(String type, JSONObject data) {
        String id = Crypto.uuid();
        String op = operator == null ? null : operator.optString("id");
        db.insert(id, type, op, Instant.now().toString(), data);
        synchronized (this) { applyLocal(type, data); persistSnapshot(); }
        notifyChanged();
        syncOutboxSoon();
        return id;
    }

    private void syncOutboxSoon() {
        io.execute(() -> {
            try { flushOutbox(); online = true; }
            catch (Api.HttpError h) { if (h.revoked()) wipe(); }
            catch (Exception e) { online = false; }
            notifyChanged();
        });
    }

    private void persistSnapshot() { if (snapshot != null) db.put("snapshot", snapshot.toString()); }

    /** Dopo una nuova istantanea, riapplica le operazioni non ancora confermate dal server. */
    private void replayPending() {
        for (Outbox.Op op : db.pending(10_000)) applyLocal(op.type, op.data);
    }

    private void applyLocal(String type, JSONObject d) {
        if (snapshot == null) return;
        try {
            if ("appointment.status".equals(type)) {
                JSONObject a = find("appointments", d.getString("appointmentId"));
                if (a != null) a.put("status", d.getString("status"));
            } else if ("payment.record".equals(type)) {
                JSONObject a = find("appointments", d.getString("appointmentId"));
                if (a != null) {
                    BigDecimal paid = Money.of(a.optString("amountPaid")).add(Money.of(d.getString("amount")));
                    a.put("amountPaid", Money.str(paid)).put("status", "COMPLETED");
                    a.put("paymentStatus", paid.compareTo(Money.of(a.optString("total"))) >= 0 ? "PAID" : "PARTIALLY_PAID");
                }
            } else if ("appointment.create".equals(type)) {
                if (find("appointments", d.getString("appointmentId")) != null) return;
                JSONObject svc = find("services", d.getString("serviceId"));
                Instant start = Instant.parse(d.getString("startsAt"));
                int minutes = svc == null ? 30 : svc.optInt("durationMinutes", 30);
                JSONObject a = new JSONObject().put("id", d.getString("appointmentId")).put("staffId", d.getString("staffId"))
                        .put("serviceId", d.getString("serviceId")).put("serviceName", svc == null ? "" : svc.optString("name"))
                        .put("startsAt", start.toString()).put("endsAt", start.plusSeconds(minutes * 60L).toString())
                        .put("status", "CONFIRMED").put("price", svc == null ? "0.00" : svc.optString("price", "0.00"))
                        .put("total", svc == null ? "0.00" : svc.optString("price", "0.00")).put("amountPaid", "0.00")
                        .put("paymentStatus", "UNPAID").put("notes", d.optString("notes")).put("source", "POSTAZIONE").put("local", true);
                if (d.has("customerId")) {
                    JSONObject c = find("customers", d.getString("customerId"));
                    a.put("customerId", d.getString("customerId"));
                    if (c != null) a.put("customerName", c.optString("name")).put("customerPhone", c.optString("phone"));
                } else if (d.has("customer")) {
                    JSONObject c = d.getJSONObject("customer");
                    a.put("customerName", c.optString("name")).put("customerPhone", c.optString("phone"));
                }
                snapshot.getJSONArray("appointments").put(a);
            }
        } catch (Exception ignored) {}
    }

    public List<String> takeOperationErrors() { return db.takeUnseenErrors(); }

    // ------------------------------------------------------------ fiscale
    public JSONObject fiscalConfig() { JSONObject s = snapshot(); return s == null ? null : s.optJSONObject("fiscal"); }

    public String fiscalModel() {
        JSONObject f = fiscalConfig();
        if (f == null || f.isNull("model")) return null;
        String m = f.optString("model");
        return m.isEmpty() ? null : m;
    }

    public boolean dcr13Installed() {
        try { context.getPackageManager().getPackageInfo(DCR13_PACKAGE, 0); return true; } catch (PackageManager.NameNotFoundException e) { return false; }
    }

    /** Registratore utilizzabile da questa postazione. */
    public String fiscalUnavailableReason() {
        String m = fiscalModel();
        if (m == null) return "Nessun registratore telematico configurato in dashboard";
        if ("AXON_DCR13".equals(m) && !dcr13Installed()) return "DCR13 configurata ma questa postazione non è un dispositivo Axon DCR13/C80";
        if ("AXON_DADO".equals(m) && fiscalConfig().optString("host").isEmpty()) return "Indirizzo IP Axon Dado non configurato";
        if (!"AXON_DADO".equals(m) && !"AXON_DCR13".equals(m)) return "Modello fiscale non supportato: " + m;
        return null;
    }

    public int localInt(String key, int def) { try { return Integer.parseInt(db.get(key)); } catch (Exception e) { return def; } }
    public void setLocalInt(String key, int v) { db.put(key, String.valueOf(v)); }

    public int department() {
        int override = localInt("fiscal_department", 0);
        if (override > 0) return override;
        try { return Integer.parseInt(fiscalConfig().optString("vatCode", "1").trim()); } catch (Exception e) { return 1; }
    }

    private AxonProtocol.Wire openWire(boolean dcr13) throws Exception {
        if (dcr13) return new Dcr13Wire(context);
        JSONObject f = fiscalConfig();
        return new AxonHttpWire(f.optString("host"), f.optInt("port", 80));
    }

    public void testFiscal(Callback<String> cb) {
        fiscalIo.execute(() -> {
            AxonProtocol.Wire w = null;
            try {
                String reason = fiscalUnavailableReason();
                if (reason != null) throw new Exception(reason);
                boolean dcr13 = "AXON_DCR13".equals(fiscalModel());
                w = openWire(dcr13);
                deliver(cb, AxonProtocol.health(w, dcr13), null);
            } catch (Exception e) { deliver(cb, null, e); }
            finally { if (w instanceof AutoCloseable) try { ((AutoCloseable) w).close(); } catch (Exception ignored) {} }
        });
    }

    /** Emette lo scontrino col pattern journal e accoda fiscal.receipt con l'esito. */
    public void emitReceipt(String appointmentId, String description, BigDecimal amount, String method, Callback<FiscalJournal.Entry> cb) {
        fiscalIo.execute(() -> {
            FiscalJournal.Entry e = new FiscalJournal.Entry();
            e.id = Crypto.uuid(); e.appointmentId = appointmentId; e.amount = Money.str(amount); e.method = method;
            e.model = fiscalModel(); e.createdAt = System.currentTimeMillis();
            AxonProtocol.Wire w = null;
            try {
                if (!can("cassa.fiscale")) throw new FiscalErrors.NotSent(new Exception("Operatore senza permesso cassa.fiscale"));
                String reason = fiscalUnavailableReason();
                if (reason != null) throw new FiscalErrors.NotSent(new Exception(reason));
                try { FiscalJournal.requireClear(db); } catch (Exception blocked) { deliver(cb, null, blocked); return; }
                boolean dcr13 = "AXON_DCR13".equals(e.model);
                FiscalSale sale = new FiscalSale(e.id, appointmentId, description, amount, method, department(),
                        localInt("fiscal_cash_index", 1), localInt("fiscal_card_index", 2));
                try { w = openWire(dcr13); } catch (Exception offline) { throw new FiscalErrors.NotSent(offline); }
                final AxonProtocol.Wire wire = w;
                FiscalProof proof = AxonProtocol.emit(wire, sale, dcr13, () -> { e.state = FiscalJournal.STARTED; db.save(e); });
                e.state = FiscalJournal.EMITTED; e.documentNumber = proof.documentNumber(); e.detail = proof.serial;
                db.save(e);
            } catch (FiscalErrors.NotSent ns) {
                e.state = FiscalJournal.NOT_SENT; e.detail = ns.getMessage(); db.save(e);
            } catch (Exception uncertain) {
                e.state = FiscalJournal.UNCERTAIN; e.detail = uncertain.getMessage(); db.save(e);
            } finally {
                if (w instanceof AutoCloseable) try { ((AutoCloseable) w).close(); } catch (Exception ignored) {}
            }
            sendFiscalOutcome(e, null);
            deliver(cb, e, null);
        });
    }

    private void sendFiscalOutcome(FiscalJournal.Entry e, String note) {
        try {
            String outcome = FiscalJournal.EMITTED.equals(e.state) || FiscalJournal.VERIFIED_EMITTED.equals(e.state) ? "EMITTED"
                    : FiscalJournal.UNCERTAIN.equals(e.state) ? "UNCERTAIN" : "FAILED";
            JSONObject d = new JSONObject().put("amount", e.amount).put("outcome", outcome).put("model", e.model);
            if (e.appointmentId != null) d.put("appointmentId", e.appointmentId);
            if (e.documentNumber != null) d.put("documentNumber", e.documentNumber);
            if ("EMITTED".equals(outcome)) d.put("documentDate", Instant.ofEpochMilli(e.createdAt).atZone(zone()).toLocalDate().toString());
            String detail = (note == null ? "" : note + " · ") + (e.detail == null ? "" : e.detail);
            if (!detail.isEmpty()) d.put("detail", detail);
            enqueue("fiscal.receipt", d);
        } catch (Exception ignored) {}
    }

    public void reviewFiscal(String id, boolean emitted, String documentNumber, Callback<Void> cb) {
        fiscalIo.execute(() -> {
            try {
                FiscalJournal.review(db, id, emitted, documentNumber);
                String who = operator == null ? "" : operator.optString("name");
                sendFiscalOutcome(db.entry(id), "Verifica manuale di " + who);
                deliver(cb, null, null);
            } catch (Exception e) { deliver(cb, null, e); }
        });
    }
}
