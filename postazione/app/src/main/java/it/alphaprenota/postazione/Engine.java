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

    /** Solo test: chiude e dimentica l'istanza (nuovo database al prossimo get). */
    public static synchronized void resetForTests() {
        if (instance != null) { instance.io.shutdownNow(); instance.fiscalIo.shutdownNow(); instance.db.close(); }
        instance = null;
    }

    /** Invio automatico dell'outbox dopo enqueue (i test lo disattivano per pilotare l'ordine). */
    public volatile boolean autoFlush = true;
    /** Esiti recenti delle operazioni (id operazione → risposta server), per la UI. */
    private final java.util.Map<String, JSONObject> opResults = java.util.Collections.synchronizedMap(new java.util.LinkedHashMap<String, JSONObject>() {
        protected boolean removeEldestEntry(java.util.Map.Entry<String, JSONObject> e) { return size() > 200; }
    });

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
        try { String s = db.get("snapshot"); snapshot = s == null ? null : cleanNulls(new JSONObject(s)); } catch (Exception e) { snapshot = null; }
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
            try { activateBlocking(baseUrl, code, name); deliver(cb, null, null); syncAsync(null); }
            catch (Exception e) { deliver(cb, null, e); }
        });
    }

    public void activateBlocking(String baseUrl, String code, String name) throws Exception {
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
        io.execute(() -> deliver(cb, null, syncBlocking()));
    }

    /** Un giro completo di sincronizzazione sul thread chiamante; ritorna l'errore o null. */
    public Exception syncBlocking() {
        if (!activated()) return new Exception("Postazione non attivata");
        syncing = true; notifyChanged();
        Exception err = null;
        try { syncNow(); online = true; lastSyncError = null; lastSyncAt = System.currentTimeMillis(); autoFiscalizeAcconti(); }
        catch (Api.HttpError h) {
            err = h; online = true; lastSyncError = h.getMessage();
            if (h.revoked()) wipe();
        } catch (Exception e) { err = e; online = false; lastSyncError = e.getMessage(); }
        syncing = false; notifyChanged();
        return err;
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
        cleanNulls(snap);
        db.put("snapshot", snap.toString());
        synchronized (this) { snapshot = snap; replayPending(); reloadOperator(); }
        // operazioni accodate durante il download
        flushOutbox();
    }

    private void observeServerTime(String iso) {
        try { long t = Instant.parse(iso).toEpochMilli(); if (t > clockMax()) db.put("clock_max", String.valueOf(t)); } catch (Exception ignored) {}
    }

    private Outbox.Result flushOutbox() throws Exception {
        final String url = baseUrl(), auth = bearer();
        final Exception[] httpError = {null};
        Outbox.Result r = Outbox.flush(db, body -> {
            try { return Api.call(url, "POST", "/api/postazioni/operazioni", auth, body); }
            catch (Api.HttpError h) { if (h.status == 401 || h.status == 403) httpError[0] = h; throw h; }
        });
        opResults.putAll(r.responses);
        for (java.util.Map.Entry<String, JSONObject> x : r.responses.entrySet()) {
            JSONObject res = x.getValue().optJSONObject("result");
            if (x.getValue().optBoolean("ok") && res != null && res.has("saleId") && res.has("total")) db.settleCashAmount(x.getKey(), res.optString("total"));
            db.settleCash(x.getKey(), x.getValue().optBoolean("ok"));
        }
        if (httpError[0] != null) throw httpError[0];
        if (r.failed > 0) notifyChanged();
        return r;
    }

    /** Invia l'outbox sul thread chiamante (test / azioni che richiedono il server). */
    public Outbox.Result flushBlocking() throws Exception { return flushOutbox(); }

    /** Risposta del server per un'operazione già inviata (null se non ancora inviata). */
    public JSONObject opResult(String opId) { return opResults.get(opId); }

    /**
     * Invio immediato di una singola operazione (dopo aver svuotato la coda, per mantenere l'ordine).
     * Ritorna la risposta {id, ok, error, retry, result}. Eccezione = server non raggiungibile: nulla è stato accodato.
     * Se ok la modifica viene applicata anche alla cache locale.
     */
    public JSONObject submitBlocking(String type, JSONObject data) throws Exception {
        Outbox.Result before = flushOutbox();
        if (before.stopped && db.pendingCount() > 0) throw new java.io.IOException("Coda operazioni non inviata: server non raggiungibile");
        String id = Crypto.uuid();
        JSONObject op = new JSONObject().put("id", id).put("type", type).put("operatorId", operator == null ? JSONObject.NULL : operator.optString("id"))
                .put("at", Instant.now().toString()).put("data", data);
        JSONObject res = Api.call(baseUrl(), "POST", "/api/postazioni/operazioni", bearer(), new JSONObject().put("operations", new JSONArray().put(op)));
        JSONArray rs = res.optJSONArray("results");
        JSONObject x = rs == null ? null : rs.optJSONObject(0);
        if (x == null) throw new java.io.IOException("Risposta del server senza esito");
        online = true;
        if (x.optBoolean("ok")) {
            logConfirmedCash(id, type, data, x.optJSONObject("result"));
            synchronized (this) { applyLocal(type, data, x.optJSONObject("result")); persistSnapshot(); }
            notifyChanged();
        }
        return x;
    }

    /** Movimento di cassa di un'operazione già confermata dal server (vendite, utilizzo buoni, storni). */
    private void logConfirmedCash(String id, String type, JSONObject data, JSONObject result) {
        String cardKind = null;
        if ("giftcard.pay".equals(type)) {
            JSONObject card = findCard(result == null ? data.optString("cardId") : result.optString("cardId", data.optString("cardId")), data.optString("code"));
            cardKind = card == null ? null : card.optString("kind");
        }
        CashLog.Entry c = CashLog.entry(type, data, result, cardKind);
        if (c != null) db.logCash(id, c.appointmentId, c.amount, c.method, operator == null ? "" : operator.optString("name"), c.kind, CashLog.OK);
    }

    private synchronized JSONObject findCard(String cardId, String code) {
        JSONObject w = snapshot == null ? null : snapshot.optJSONObject("wallet");
        JSONArray cards = w == null ? null : w.optJSONArray("giftCards");
        if (cards != null) for (int i = 0; i < cards.length(); i++) {
            JSONObject c = cards.optJSONObject(i);
            if (c != null && ((!cardId.isEmpty() && cardId.equals(c.optString("id"))) || (!code.isEmpty() && code.equalsIgnoreCase(c.optString("code"))))) return c;
        }
        return null;
    }

    public void submit(String type, JSONObject data, Callback<JSONObject> cb) {
        io.execute(() -> { try { deliver(cb, submitBlocking(type, data), null); } catch (Api.HttpError h) { if (h.revoked()) wipe(); deliver(cb, null, h); } catch (Exception e) { online = false; deliver(cb, null, e); } });
    }

    // ------------------------------------------------------------ letture online (v2)
    /** Letture online: inviano l'operatore che ha sbloccato l'app (X-Operator-Id), verificato dal server per report e schede cliente. */
    public JSONObject getBlocking(String path) throws Exception {
        java.util.Map<String, String> h = new java.util.HashMap<>();
        synchronized (this) { if (operator != null) h.put("X-Operator-Id", operator.optString("id")); }
        JSONObject r = Api.call(baseUrl(), "GET", path, bearer(), null, h);
        online = true;
        return r;
    }

    public void read(String path, Callback<JSONObject> cb) {
        io.execute(() -> { try { deliver(cb, getBlocking(path), null); } catch (Api.HttpError h) { if (h.revoked()) wipe(); deliver(cb, null, h); } catch (Exception e) { deliver(cb, null, e); } });
    }

    // ------------------------------------------------------------ v5: profilo attività, moduli, immagini
    public synchronized int apiVersion() { return snapshot == null ? 0 : snapshot.optInt("apiVersion", 1); }
    public synchronized JSONObject profile() { return snapshot == null ? null : snapshot.optJSONObject("profile"); }
    /** Vocabolario della categoria (v7): etichetta per chiave, oppure il predefinito se manca. */
    public synchronized String label(String key, String def) {
        JSONObject l = snapshot == null ? null : snapshot.optJSONObject("labels");
        String v = l == null || l.isNull(key) ? "" : l.optString(key, "").trim();
        return v.isEmpty() ? def : v;
    }
    public synchronized JSONObject modules() { return snapshot == null ? null : snapshot.optJSONObject("modules"); }

    /** Carica un'immagine JPEG del profilo (solo amministratori). Ritorna la chiave nel bucket. */
    public void uploadImage(byte[] jpeg, String filename, Api.Progress progress, Callback<String> cb) { uploadImage(jpeg, filename, null, progress, cb); }

    /** v8: con petId la foto va nell'archivio privato dell'animale (permesso clienti.edit). */
    public void uploadImage(byte[] jpeg, String filename, String petId, Api.Progress progress, Callback<String> cb) {
        io.execute(() -> {
            try {
                java.util.Map<String, String> h = new java.util.HashMap<>();
                synchronized (this) { if (operator != null) h.put("X-Operator-Id", operator.optString("id")); }
                if (petId != null) h.put("X-Pet-Id", petId);
                JSONObject r = Api.upload(baseUrl(), "/api/postazioni/media", bearer(), h, filename, "image/jpeg", jpeg, progress);
                online = true;
                String key = r.optString("key");
                if (key.isEmpty()) throw new java.io.IOException("Risposta del server senza immagine");
                deliver(cb, key, null);
            } catch (Api.HttpError e) { if (e.revoked()) wipe(); deliver(cb, null, e); }
            catch (Exception e) { deliver(cb, null, e); }
        });
    }

    final java.util.Map<String, android.graphics.Bitmap> thumbs = java.util.Collections.synchronizedMap(new java.util.LinkedHashMap<String, android.graphics.Bitmap>(16, 0.75f, true) {
        @Override protected boolean removeEldestEntry(java.util.Map.Entry<String, android.graphics.Bitmap> e) { return size() > 40; }
    });

    /** Anteprima di un'immagine del profilo (URL firmato dal server, poi scaricata e ridotta). */
    public void thumbnail(String key, int maxSidePx, Callback<android.graphics.Bitmap> cb) {
        android.graphics.Bitmap cached = thumbs.get(key);
        if (cached != null) { cb.done(cached, null); return; }
        io.execute(() -> {
            try {
                JSONObject r = getBlocking("/api/postazioni/media?key=" + q(key));
                byte[] bytes = Api.download(r.getString("url"), 12 * 1024 * 1024);
                android.graphics.Bitmap b = ImageTools.decode(bytes, maxSidePx);
                if (b == null) throw new Exception("Immagine non leggibile");
                thumbs.put(key, b);
                deliver(cb, b, null);
            } catch (Exception e) { deliver(cb, null, e); }
        });
    }

    public static String q(String v) { try { return java.net.URLEncoder.encode(v, "UTF-8"); } catch (Exception e) { return v; } }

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

    public synchronized List<JSONObject> items(String key) {
        List<JSONObject> out = new ArrayList<>(); JSONArray a = list(key);
        for (int i = 0; i < a.length(); i++) { JSONObject o = a.optJSONObject(i); if (o != null) out.add(o); }
        return out;
    }

    public synchronized JSONObject inventory() {
        JSONObject i = snapshot == null ? null : snapshot.optJSONObject("inventory");
        return i == null ? new JSONObject() : i;
    }

    public synchronized List<JSONObject> inventoryItems(String key) {
        List<JSONObject> out = new ArrayList<>(); JSONArray a = inventory().optJSONArray(key);
        if (a != null) for (int i = 0; i < a.length(); i++) out.add(a.optJSONObject(i));
        return out;
    }

    public synchronized JSONObject fidelity() {
        JSONObject f = snapshot == null ? null : snapshot.optJSONObject("fidelity");
        return f == null ? new JSONObject() : f;
    }

    public synchronized boolean staffDoes(String staffId, String serviceId) {
        return LocalApply.hasAssignment(list("staffServices"), staffId, serviceId);
    }

    /** Servizi aggiungibili come extra a un appuntamento col servizio dato (additionalServiceMode). */
    public List<JSONObject> compatibleExtras(String serviceId) {
        JSONObject main = find("services", serviceId);
        String mode = main == null ? "ALL" : main.optString("additionalServiceMode", "ALL");
        List<JSONObject> out = new ArrayList<>();
        if ("NONE".equals(mode)) return out;
        JSONArray ids = main == null ? null : main.optJSONArray("compatibleServiceIds");
        for (JSONObject s : activeServices()) {
            if (s.optString("id").equals(serviceId)) continue;
            if ("SELECTED".equals(mode)) {
                boolean ok = false;
                if (ids != null) for (int i = 0; i < ids.length(); i++) if (s.optString("id").equals(ids.optString(i))) ok = true;
                if (!ok) continue;
            }
            out.add(s);
        }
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

    /** Membro dello staff collegato all'operatore (dashboard › Dispositivi), o null. */
    public synchronized String linkedStaffId() {
        if (operator == null || !operator.has("staffId") || operator.isNull("staffId")) return null;
        String s = operator.optString("staffId");
        return s.isEmpty() ? null : s;
    }

    /**
     * Operatore non admin collegato a uno staff e senza "agenda.all": modifica solo i propri appuntamenti/assenze
     * (come il ruolo STAFF online; il server applica la stessa regola). null = nessuna restrizione.
     */
    public synchronized String restrictedStaffId() {
        if (operator == null || operator.optBoolean("admin")) return null;
        String s = linkedStaffId();
        return s == null || can("agenda.all") ? null : s;
    }

    /** Può modificare (agenda.edit) un appuntamento/assenza di questo collaboratore. */
    public synchronized boolean canEditFor(String staffId) {
        if (!can("agenda.edit")) return false;
        String own = restrictedStaffId();
        return own == null || own.equals(staffId);
    }

    /** Collaboratori in cui l'operatore può creare appuntamenti (tutti, o solo il proprio se limitato). */
    public List<JSONObject> editableStaff() {
        String own = restrictedStaffId();
        List<JSONObject> out = new ArrayList<>();
        for (JSONObject s : activeStaff()) if (own == null || own.equals(s.optString("id"))) out.add(s);
        return out;
    }

    /** URL pubblico di prenotazione del salone (sync v3, altrimenti ricostruito dallo slug). */
    public synchronized String bookingUrl() {
        JSONObject b = snapshot == null ? null : snapshot.optJSONObject("business");
        if (b == null) return null;
        String u = b.optString("bookingUrl");
        if (!u.isEmpty() && !b.isNull("bookingUrl")) return u;
        String slug = b.optString("slug");
        if (slug.isEmpty()) return null;
        String base = baseUrl();
        return (base.endsWith("/") ? base.substring(0, base.length() - 1) : base) + "/s/" + slug;
    }

    /** Verifica PIN (PBKDF2, lenta) su thread di lavoro. */
    public void checkPin(JSONObject op, String pin, Callback<Boolean> cb) {
        io.execute(() -> {
            long wait = PinGuard.waitSeconds(localLong("pin_locked_until"), System.currentTimeMillis());
            if (wait > 0) { deliver(cb, null, new IllegalStateException("Troppi PIN errati: riprova tra " + wait + " s")); return; }
            boolean ok = Crypto.verifyPin(pin, op.optString("pinSalt"), op.optString("pinHash"), op.optInt("iterations"));
            if (ok) { db.put("pin_failures", null); db.put("pin_locked_until", null); }
            else {
                int failures = localInt("pin_failures", 0) + 1;
                setLocalInt("pin_failures", failures);
                long lock = PinGuard.lockMillis(failures);
                if (lock > 0) db.put("pin_locked_until", String.valueOf(System.currentTimeMillis() + lock));
            }
            deliver(cb, ok, null);
        });
    }

    private long localLong(String key) { try { return Long.parseLong(db.get(key)); } catch (Exception e) { return 0; } }

    // ------------------------------------------------------------ operazioni
    /** Accoda un'operazione, la applica subito alla cache locale e prova a inviarla. */
    public String enqueue(String type, JSONObject data) {
        String id = Crypto.uuid();
        String op = operator == null ? null : operator.optString("id");
        db.insert(id, type, op, Instant.now().toString(), data);
        // Registro cassa: in attesa finché il server non conferma (rifiuto = riga cancellata), vedi flushOutbox.
        if ("payment.record".equals(type)) db.logCash(id, data.optString("appointmentId"), data.optString("amount"), data.optString("method"), operator == null ? "" : operator.optString("name"), CashLog.INCASSO, CashLog.PENDING);
        if ("sale.quick".equals(type)) db.logCash(id, null, data.optString("total"), data.optString("method"), operator == null ? "" : operator.optString("name"), CashLog.VENDITA, CashLog.PENDING);
        synchronized (this) { applyLocal(type, data, null); persistSnapshot(); }
        notifyChanged();
        syncOutboxSoon();
        return id;
    }

    private void syncOutboxSoon() {
        if (!autoFlush) return;
        io.execute(() -> {
            try {
                Outbox.Result r = flushOutbox(); online = true;
                // rifiuto definitivo: la modifica ottimistica va annullata → nuova istantanea
                if (r.failed > 0) syncBlocking();
            }
            catch (Api.HttpError h) { if (h.revoked()) wipe(); }
            catch (Exception e) { online = false; }
            notifyChanged();
        });
    }

    private void persistSnapshot() { if (snapshot != null) db.put("snapshot", snapshot.toString()); }

    /** Dopo una nuova istantanea, riapplica le operazioni non ancora confermate dal server. */
    private void replayPending() {
        for (Outbox.Op op : db.pending(10_000)) applyLocal(op.type, op.data, null);
    }

    /** Aggiornamento ottimistico della cache: la prossima istantanea del server è comunque la verità. */
    private void applyLocal(String type, JSONObject d, JSONObject result) {
        if (snapshot == null) return;
        try {
            LocalApply.apply(snapshot, type, d, result);
        } catch (Exception ignored) {}
    }

    public List<String> takeOperationErrors() { return db.takeUnseenErrors(); }

    // ------------------------------------------------------------ fiscale
    private final java.util.concurrent.atomic.AtomicInteger fiscalRunning = new java.util.concurrent.atomic.AtomicInteger();
    private volatile long lastFiscalStart;
    /** Esegue un'operazione fiscale tracciandola: l'aggiornamento in-app non si installa mentre è in corso. */
    private void fiscal(Runnable r) { fiscal(r, false); }
    /** commands = invia documenti/chiusure al registratore: solo questi bloccano l'aggiornamento per 2 minuti dopo l'avvio. */
    private void fiscal(Runnable r, boolean commands) {
        fiscalRunning.incrementAndGet();
        if (commands) lastFiscalStart = System.currentTimeMillis();
        try {
            fiscalIo.execute(() -> { try { r.run(); } finally { fiscalRunning.decrementAndGet(); } });
        } catch (RuntimeException e) { fiscalRunning.decrementAndGet(); throw e; }
    }
    /** Motivo per rimandare un aggiornamento dell'app (null = libero). */
    public String updateDeferReason() { return AppUpdate.deferReason(fiscalRunning.get() > 0, lastFiscalStart, System.currentTimeMillis()); }
    public static final String UPDATE_MANIFEST_PATH = "/api/app-updates/postazione";
    public String updateManifestUrl() { return baseUrl().replaceAll("/+$", "") + UPDATE_MANIFEST_PATH; }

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

    /** Solo test: registratore simulato al posto di quello reale. */
    static volatile AxonProtocol.Wire testWire;

    private AxonProtocol.Wire openWire(boolean dcr13) throws Exception {
        if (testWire != null) return testWire;
        if (dcr13) return new Dcr13Wire(context);
        JSONObject f = fiscalConfig();
        return new AxonHttpWire(f.optString("host"), f.optInt("port", 80));
    }

    /** Solo lettura: numero di chiusure Z completate (DCR13, comando "i/"). Nessun comando fiscale di chiusura. */
    public void readZCounter(Callback<Integer> cb) {
        fiscal(() -> {
            AxonProtocol.Wire w = null;
            try {
                if (!"AXON_DCR13".equals(fiscalModel())) throw new Exception("Contatore Z disponibile solo su DCR13");
                String reason = fiscalUnavailableReason();
                if (reason != null) throw new Exception(reason);
                w = openWire(true);
                deliver(cb, AxonProtocol.zCompleted(w), null);
            } catch (Exception e) { deliver(cb, null, e); }
            finally { if (w instanceof AutoCloseable) try { ((AutoCloseable) w).close(); } catch (Exception ignored) {} }
        });
    }

    public void testFiscal(Callback<String> cb) { testFiscal(null, cb); }

    /** Verifica il registratore; con cfg (modello/host/porta non ancora salvati) prova quella configurazione. */
    public void testFiscal(JSONObject cfg, Callback<String> cb) {
        fiscal(() -> {
            AxonProtocol.Wire w = null;
            try {
                boolean dcr13;
                if (cfg == null) {
                    String reason = fiscalUnavailableReason();
                    if (reason != null) throw new Exception(reason);
                    dcr13 = "AXON_DCR13".equals(fiscalModel());
                    w = openWire(dcr13);
                } else {
                    String model = cfg.optString("model");
                    dcr13 = "AXON_DCR13".equals(model);
                    if (dcr13 && !dcr13Installed()) throw new Exception("Questa postazione non è un dispositivo Axon DCR13/C80");
                    if (!dcr13 && !"AXON_DADO".equals(model)) throw new Exception("Seleziona il modello del registratore");
                    if (!dcr13 && cfg.optString("host").trim().isEmpty()) throw new Exception("Indica l'indirizzo IP del registratore");
                    w = dcr13 ? new Dcr13Wire(context) : new AxonHttpWire(cfg.optString("host").trim(), cfg.optInt("port", 80));
                }
                deliver(cb, AxonProtocol.health(w, dcr13), null);
            } catch (Exception e) { deliver(cb, null, e); }
            finally { if (w instanceof AutoCloseable) try { ((AutoCloseable) w).close(); } catch (Exception ignored) {} }
        });
    }

    /** Emette lo scontrino col pattern journal e accoda fiscal.receipt con l'esito. */
    public void emitReceipt(String appointmentId, String description, BigDecimal amount, String method, Callback<FiscalJournal.Entry> cb) {
        emitReceipt(appointmentId, description, amount, BigDecimal.ZERO, method, cb);
    }

    /** Parte online ancora da scontrinare per l'appuntamento (snapshot v9 + registro locale). */
    public BigDecimal prepaidToFiscalize(String appointmentId) {
        JSONObject a = appointmentId == null ? null : find("appointments", appointmentId);
        if (a == null) return BigDecimal.ZERO;
        return FiscalSale.prepaidToInclude(Money.of(a.optString("onlineToFiscalize", "0")), db.all(), appointmentId);
    }

    /** Prepagato da riproporre ritentando uno scontrino non emesso (0 se nel frattempo è stato incluso in un altro). */
    public BigDecimal retryPrepaid(FiscalJournal.Entry e) {
        return FiscalSale.prepaidToInclude(e.prepaid == null ? BigDecimal.ZERO : Money.of(e.prepaid), db.all(), e.appointmentId);
    }

    /** {@code prepaid}: parte già pagata online da registrare come pagamento elettronico (totale = amount + prepaid). */
    public void emitReceipt(String appointmentId, String description, BigDecimal amount, BigDecimal prepaid, String method, Callback<FiscalJournal.Entry> cb) {
        emitReceipt(appointmentId, null, description, amount, prepaid, method, cb);
    }

    /** {@code saleId}: vendita al banco (v11) a cui appartiene lo scontrino (storico, storno, annullo). */
    public void emitReceipt(String appointmentId, String saleId, String description, BigDecimal amount, BigDecimal prepaid, String method, Callback<FiscalJournal.Entry> cb) {
        emitCore(null, appointmentId, saleId, description, amount, prepaid, method, cb);
    }

    // ------------------------------------------------------------ v12: scontrino acconto dei pagamenti online
    /** Pagamenti online da documentare (istantanea v12), esclusi quelli che questa postazione ha già emesso / ha in verifica. */
    public List<JSONObject> accontiToFiscalize() {
        List<JSONObject> out = new ArrayList<>();
        if (apiVersion() < 12) return out;
        List<FiscalJournal.Entry> journal = db.all();
        for (JSONObject x : items("onlineAcconti")) {
            if (FiscalSale.prepaidToInclude(Money.of(x.optString("amount", "0")), journal, x.optString("appointmentId")).signum() > 0) out.add(x);
        }
        return out;
    }

    /** Parte online già documentata con lo scontrino acconto (server v12 o registro locale non ancora sincronizzato). */
    public BigDecimal accontoFiscalized(JSONObject a) {
        BigDecimal server = Money.of(a.optString("onlineAccontoFiscalized", "0"));
        if (server.signum() > 0) return server;
        FiscalJournal.Entry x = accontoReceipt(a.optString("id"), null);
        if (x == null || x.prepaid == null || FiscalSale.prepaidToInclude(Money.of(x.prepaid), db.all(), a.optString("id")).signum() != 0) return BigDecimal.ZERO;
        return Money.of(x.prepaid);
    }

    public String accontoDocument(JSONObject a) {
        String d = a.isNull("onlineAccontoDocument") ? "" : a.optString("onlineAccontoDocument");
        if (!d.isEmpty()) return d;
        FiscalJournal.Entry x = accontoReceipt(a.optString("id"), null);
        return x == null ? null : x.documentNumber;
    }

    /** In carico a un'altra postazione (non va emesso da qui). */
    public boolean claimedElsewhere(JSONObject acconto) {
        String by = acconto.isNull("claimedBy") ? "" : acconto.optString("claimedBy");
        return !by.isEmpty() && !by.equals(deviceId());
    }

    /** Annulli da fare dopo un rimborso di un acconto già scontrinato (istantanea v12). */
    public List<JSONObject> onlineVoidTasks() { return apiVersion() < 12 ? new ArrayList<>() : items("onlineVoidTasks"); }

    /** Scontrino acconto emesso (o in verifica) da questa postazione con quel numero documento. */
    public FiscalJournal.Entry accontoReceipt(String appointmentId, String documentNumber) {
        for (FiscalJournal.Entry x : db.all()) if (FiscalJournal.ACCONTO.equals(x.kind) && appointmentId.equals(x.appointmentId)
                && (documentNumber == null || documentNumber.equals(x.documentNumber)) && (x.emitted() || FiscalJournal.needsReview(x))) return x;
        return null;
    }

    /** Motivo dell'ultimo tentativo di scontrino acconto non riuscito (anche se fermato prima del registro), per la schermata Scontrini. */
    private final java.util.Map<String, String> accontoLastError = new java.util.concurrent.ConcurrentHashMap<>();
    public String lastAccontoError(String appointmentId) { return appointmentId == null ? null : accontoLastError.get(appointmentId); }

    /** Motivo breve e leggibile di un esito non riuscito (una riga, max 160 caratteri). */
    public static String shortReason(String detail) {
        if (detail == null) return "";
        String t = detail.replaceAll("\\s+", " ").trim();
        return t.length() > 160 ? t.substring(0, 159) + "…" : t;
    }

    private void noteFiscalFailure(FiscalJournal.Entry e, String kind, String appointmentId, Throwable blocked) {
        boolean acconto = FiscalJournal.ACCONTO.equals(kind) && appointmentId != null;
        if (blocked != null) {
            String r = shortReason(blocked.getMessage());
            android.util.Log.w("AlphaFiscal", "Scontrino " + (acconto ? "acconto " : "") + "non avviato: " + r);
            if (acconto) accontoLastError.put(appointmentId, r);
            return;
        }
        if (FiscalJournal.NOT_SENT.equals(e.state) || FiscalJournal.UNCERTAIN.equals(e.state)) {
            String r = shortReason(e.detail);
            android.util.Log.w("AlphaFiscal", (e.isVoid() ? "Annullo " : acconto ? "Scontrino acconto " : "Scontrino ") + e.state + ": " + r);
            if (acconto) accontoLastError.put(appointmentId, r);
        } else if (acconto && e.emitted()) accontoLastError.remove(appointmentId);
    }

    private final java.util.Set<String> accontiQueued = java.util.Collections.synchronizedSet(new java.util.HashSet<>());

    /**
     * Emissione automatica alla prima occasione (dopo ogni sincronizzazione riuscita): solo con un operatore che ha cassa.fiscale,
     * registratore configurato, nessun esito da verificare, server v12. Exactly-once: presa in carico sul server prima dell'invio,
     * registro locale durevole, esito incerto = mai ripetuto.
     */
    public void autoFiscalizeAcconti() {
        if (apiVersion() < 12 || !can("cassa.fiscale") || fiscalUnavailableReason() != null || localInt("acconti_auto_off", 0) == 1) return;
        if (FiscalJournal.blocking(db) != null || FiscalClosing.blocking(db) != null) return;
        for (JSONObject x : accontiToFiscalize()) {
            if (claimedElsewhere(x) || !accontiQueued.add(x.optString("appointmentId"))) continue;
            emitAcconto(x, (entry, err) -> accontiQueued.remove(x.optString("appointmentId")));
        }
    }

    /** Scontrino acconto per un pagamento online (importo e descrizione dal server alla presa in carico). */
    public void emitAcconto(JSONObject acconto, Callback<FiscalJournal.Entry> cb) {
        emitCore(FiscalJournal.ACCONTO, acconto.optString("appointmentId"), null, acconto.optString("receiptText", acconto.optString("description", "Acconto prenotazione")),
                BigDecimal.ZERO.setScale(2), Money.of(acconto.optString("amount", "0")), "CARD", cb);
    }

    /** Annullo dello scontrino acconto fatto a mano sul registratore (solo online: chiude l'annullo da fare). */
    public void markOnlineVoidDone(String appointmentId, String voidDocument, Callback<JSONObject> cb) {
        try {
            JSONObject d = new JSONObject().put("appointmentId", appointmentId);
            if (voidDocument != null && !voidDocument.trim().isEmpty()) d.put("documentNumber", voidDocument.trim());
            submit("online.void.done", d, (r, ex) -> {
                if (ex == null && r != null && r.optBoolean("ok")) {
                    // annullo manuale: lo si registra anche nel registro locale (riepiloghi, riemissione del trattenuto)
                    JSONObject task = null;
                    for (JSONObject t : onlineVoidTasks()) if (appointmentId.equals(t.optString("appointmentId"))) task = t;
                    FiscalJournal.Entry o = accontoReceipt(appointmentId, task == null || task.isNull("document") ? null : task.optString("document"));
                    if (o != null && FiscalJournal.voidOf(db, o.id) == null) {
                        FiscalJournal.Entry v = new FiscalJournal.Entry();
                        v.id = Crypto.uuid(); v.kind = FiscalJournal.VOID; v.originalId = o.id; v.appointmentId = appointmentId; v.model = o.model;
                        v.state = FiscalJournal.VERIFIED_EMITTED; v.createdAt = System.currentTimeMillis(); v.method = o.method;
                        v.amount = Money.str(Money.of(o.amount).add(o.prepaid == null ? BigDecimal.ZERO : Money.of(o.prepaid)));
                        v.documentNumber = d.optString("documentNumber", null); v.detail = "Annullo manuale sul registratore";
                        db.save(v);
                    }
                }
                if (cb != null) cb.done(r, ex);
            });
        } catch (Exception e) { deliver(cb, null, e); }
    }

    /**
     * Presa in carico sul server (v12) prima di inviare al registratore un documento con la parte online.
     * Ritorna la risposta del claim, null se il server non è raggiungibile.
     */
    private JSONObject claimOnline(String appointmentId) {
        try { return submitBlocking("online.fiscal.claim", new JSONObject().put("appointmentId", appointmentId)); }
        catch (Exception offline) { return null; }
    }

    private void emitCore(String kind, String appointmentId, String saleId, String description0, BigDecimal amount, BigDecimal prepaid0, String method, Callback<FiscalJournal.Entry> cb) {
        fiscal(() -> {
            String description = description0;
            BigDecimal prepaid = prepaid0;
            boolean acconto = FiscalJournal.ACCONTO.equals(kind);
            FiscalJournal.Entry e = new FiscalJournal.Entry();
            e.id = Crypto.uuid(); e.kind = kind; e.appointmentId = appointmentId; e.saleId = saleId; e.amount = Money.str(amount); e.method = method;
            e.model = fiscalModel(); e.createdAt = System.currentTimeMillis();
            AxonProtocol.Wire w = null;
            try {
                if (!can("cassa.fiscale")) throw new FiscalErrors.NotSent(new Exception("Operatore senza permesso cassa.fiscale"));
                String reason = fiscalUnavailableReason();
                if (reason != null) throw new FiscalErrors.NotSent(new Exception(reason));
                try {
                    FiscalJournal.requireClear(db);
                    FiscalClosing.Entry zb = FiscalClosing.blocking(db);
                    if (zb != null) throw new Exception("Chiusura " + zb.kind + " con esito da verificare: risolvila in Chiusura prima di emettere scontrini.");
                    // v12: la parte online va documentata una sola volta tra tutte le postazioni → presa in carico sul server
                    if (acconto || (appointmentId != null && prepaid != null && prepaid.signum() > 0 && apiVersion() >= 12)) {
                        if (acconto && FiscalSale.prepaidToInclude(prepaid, db.all(), appointmentId).signum() <= 0) throw new Exception("Acconto già scontrinato da questa postazione");
                        JSONObject claim = claimOnline(appointmentId);
                        if (claim == null && acconto) throw new Exception("Serve la connessione al server per emettere lo scontrino dell'acconto: verrà emesso appena torna online.");
                        if (claim != null && !claim.optBoolean("ok")) throw new Exception(claim.optString("error", "Presa in carico rifiutata") + (acconto ? "" : " Sincronizza e riprova: lo scontrino coprirà solo il resto."));
                        JSONObject r = claim == null ? null : claim.optJSONObject("result");
                        if (acconto && r != null) {
                            prepaid = Money.of(r.optString("amount", Money.str(prepaid)));
                            description = r.optString("receiptText", r.optString("description", description));
                        }
                    }
                } catch (Exception blocked) { noteFiscalFailure(null, kind, appointmentId, blocked); deliver(cb, null, blocked); return; }
                e.prepaid = prepaid != null && prepaid.signum() > 0 ? Money.str(prepaid) : null;
                boolean dcr13 = "AXON_DCR13".equals(e.model);
                FiscalSale sale = new FiscalSale(e.id, appointmentId, description, amount, prepaid, method, department(),
                        localInt("fiscal_cash_index", 1), localInt("fiscal_card_index", 2));
                try { w = openWire(dcr13); } catch (Exception offline) { throw new FiscalErrors.NotSent(offline); }
                final AxonProtocol.Wire wire = w;
                FiscalProof proof = AxonProtocol.emit(wire, sale, dcr13, () -> { e.state = FiscalJournal.STARTED; db.save(e); });
                e.state = FiscalJournal.EMITTED; e.documentNumber = proof.documentNumber(); e.detail = proof.serial;
                e.docDate = proof.date != null ? proof.date : LocalDate.now(zone()).toString();
                db.save(e);
            } catch (FiscalErrors.NotSent ns) {
                e.state = FiscalJournal.NOT_SENT; e.detail = ns.getMessage(); db.save(e);
            } catch (Exception uncertain) {
                e.state = FiscalJournal.UNCERTAIN; e.detail = uncertain.getMessage(); db.save(e);
            } finally {
                if (w instanceof AutoCloseable) try { ((AutoCloseable) w).close(); } catch (Exception ignored) {}
            }
            noteFiscalFailure(e, kind, appointmentId, null);
            sendFiscalOutcome(e, null);
            deliver(cb, e, null);
        }, true);
    }

    /**
     * Annullo automatico dello scontrino {@code originalId} sul registratore (Axon Dado, v11). Stesse regole dell'emissione:
     * intento durevole prima dell'unico comando, esito incerto = blocco finché l'operatore non verifica, mai un secondo annullo.
     */
    public void voidReceipt(String originalId, Callback<FiscalJournal.Entry> cb) {
        fiscal(() -> {
            FiscalJournal.Entry o = db.entry(originalId);
            FiscalJournal.Entry e = new FiscalJournal.Entry();
            e.id = Crypto.uuid(); e.kind = FiscalJournal.VOID; e.originalId = originalId; e.model = fiscalModel(); e.createdAt = System.currentTimeMillis();
            e.amount = o == null ? "0.00" : Money.str(Money.of(o.amount).add(o.prepaid == null ? BigDecimal.ZERO : Money.of(o.prepaid))); e.method = o == null ? null : o.method; e.saleId = o == null ? null : o.saleId; e.appointmentId = o == null ? null : o.appointmentId;
            AxonProtocol.Wire w = null;
            try {
                if (!can("cassa.fiscale") || !(can("cassa.storno") || isAdmin())) { deliver(cb, null, new Exception("Servono i permessi cassa.fiscale e cassa.storno")); return; }
                String reason = fiscalUnavailableReason();
                if (reason == null) reason = FiscalJournal.voidBlocker(db, o, fiscalModel());
                if (reason == null) {
                    try {
                        FiscalJournal.requireClear(db);
                        FiscalClosing.Entry zb = FiscalClosing.blocking(db);
                        if (zb != null) throw new Exception("Chiusura " + zb.kind + " con esito da verificare: risolvila in Chiusura prima.");
                    } catch (Exception blocked) { reason = blocked.getMessage(); }
                }
                if (reason != null) { deliver(cb, null, new Exception(reason)); return; }
                int[] zn = FiscalJournal.zAndNumber(o.documentNumber);
                try { w = openWire(false); } catch (Exception offline) { throw new FiscalErrors.NotSent(offline); }
                FiscalProof proof = AxonProtocol.voidReceipt(w, o.docDate, zn[0], zn[1], o.detail, () -> { e.state = FiscalJournal.STARTED; db.save(e); });
                e.state = FiscalJournal.EMITTED; e.documentNumber = proof.documentNumber(); e.detail = proof.serial; e.docDate = proof.date;
                db.save(e);
            } catch (FiscalErrors.NotSent ns) {
                e.state = FiscalJournal.NOT_SENT; e.detail = ns.getMessage(); db.save(e);
            } catch (Exception uncertain) {
                e.state = FiscalJournal.UNCERTAIN; e.detail = uncertain.getMessage(); db.save(e);
            } finally { closeWire(w); }
            noteFiscalFailure(e, FiscalJournal.VOID, null, null);
            sendFiscalOutcome(e, null);
            deliver(cb, e, null);
        }, true);
    }

    private void sendFiscalOutcome(FiscalJournal.Entry e, String note) {
        try {
            String outcome = FiscalJournal.EMITTED.equals(e.state) || FiscalJournal.VERIFIED_EMITTED.equals(e.state) ? "EMITTED"
                    : FiscalJournal.UNCERTAIN.equals(e.state) ? "UNCERTAIN" : "FAILED";
            BigDecimal prepaid = e.prepaid == null ? BigDecimal.ZERO : Money.of(e.prepaid);
            JSONObject d = new JSONObject().put("amount", Money.str(Money.of(e.amount).add(prepaid))).put("outcome", outcome).put("model", e.model);
            boolean acconto = FiscalJournal.ACCONTO.equals(e.kind);
            if (prepaid.signum() > 0 && !acconto) d.put("prepaidOnline", Money.str(prepaid));
            if (acconto) d.put("kind", "ACCONTO");
            if (e.appointmentId != null && !e.isVoid()) d.put("appointmentId", e.appointmentId);
            if (e.documentNumber != null) d.put("documentNumber", e.documentNumber);
            if ("EMITTED".equals(outcome)) d.put("documentDate", e.docDate != null ? e.docDate : Instant.ofEpochMilli(e.createdAt).atZone(zone()).toLocalDate().toString());
            // v11: vendita al banco e annullo (il server < v11 ignora i campi in più)
            if (apiVersion() >= 11) {
                if (e.saleId != null) d.put("saleId", e.saleId);
                if (e.isVoid()) {
                    d.put("kind", "VOID");
                    FiscalJournal.Entry o = e.originalId == null ? null : db.entry(e.originalId);
                    if (o != null && o.documentNumber != null) d.put("originalDocument", o.documentNumber);
                    // v12: annullo dello scontrino acconto → chiude l'annullo da fare (e riapre il trattenuto da riemettere)
                    if (o != null && FiscalJournal.ACCONTO.equals(o.kind) && o.appointmentId != null && apiVersion() >= 12) d.put("onlineAppointmentId", o.appointmentId);
                }
            }
            if (e.isVoid() && apiVersion() < 11) d.put("amount", "0.00"); // server vecchio: un annullo non deve sommarsi agli scontrini
            String detail = (note == null ? "" : note + " · ") + (e.detail == null ? "" : e.detail);
            if (!detail.isEmpty()) d.put("detail", detail);
            enqueue("fiscal.receipt", d);
        } catch (Exception ignored) {}
    }

    // ------------------------------------------------------------ chiusura fiscale Z / lettura X
    public String today() { return LocalDate.now(zone()).toString(); }

    private void closeWire(AxonProtocol.Wire w) { if (w instanceof AutoCloseable) try { ((AutoCloseable) w).close(); } catch (Exception ignored) {} }

    private FiscalClosing.Entry newClosing(String kind, String total, int receipts) {
        FiscalClosing.Entry e = new FiscalClosing.Entry();
        e.id = Crypto.uuid(); e.kind = kind; e.model = fiscalModel(); e.createdAt = System.currentTimeMillis(); e.day = today();
        e.total = total; e.receipts = receipts; e.operator = operator == null ? "" : operator.optString("name");
        return e;
    }

    /**
     * Chiusura Z / lettura X su Axon Dado: intento salvato prima dell'invio, nessun reinvio automatico.
     * DCR13: rifiutata (la Z si esegue dal Fiscal Core, poi {@link #registerDcr13Closing}).
     */
    public void runClosing(String kind, boolean confirmSecondZ, String total, int receipts, Callback<FiscalClosing.Entry> cb) {
        fiscal(() -> {
            FiscalClosing.Entry e = newClosing(kind, total, receipts);
            AxonProtocol.Wire w = null;
            try {
                if (!can("chiusure")) throw new Exception("Operatore senza permesso chiusure");
                String reason = fiscalUnavailableReason();
                if (reason != null) throw new Exception(reason);
                if ("AXON_DCR13".equals(e.model)) throw new Exception("DCR13: la chiusura Z si esegue dal programma Fiscal Core (come AlphaMenu). Poi usa \"Registra chiusura DCR13\".");
                FiscalClosing.requireCanSend(db, kind, e.day, confirmSecondZ);
            } catch (Exception blocked) { deliver(cb, null, blocked); return; }
            try {
                try { w = openWire(false); } catch (Exception offline) { throw new FiscalErrors.NotSent(offline); }
                if (FiscalClosing.Z.equals(kind) && w instanceof AxonHttpWire) {
                    try { e.zNumber = ((AxonHttpWire) w).snapshot().getJSONObject("ej").getJSONObject("lastdoc").getInt("zno"); } catch (Exception ignored) { e.zNumber = 0; }
                }
                e.docBefore = FiscalClosing.sendDado(w, kind, () -> { e.state = FiscalClosing.STARTED; db.saveClosing(e); });
                e.state = FiscalClosing.DONE; db.saveClosing(e);
            } catch (FiscalErrors.NotSent ns) {
                e.state = FiscalClosing.NOT_SENT; e.detail = ns.getMessage(); db.saveClosing(e);
            } catch (Exception uncertain) {
                e.state = FiscalClosing.UNCERTAIN; e.detail = uncertain.getMessage(); db.saveClosing(e);
            } finally { closeWire(w); }
            if (FiscalClosing.Z.equals(kind)) sendClosing(e);
            deliver(cb, e, null);
        }, true);
    }

    /** DCR13: registra una Z eseguita dal Fiscal Core se il contatore "i/" è aumentato rispetto all'ultima registrata. */
    public void registerDcr13Closing(String total, int receipts, Callback<FiscalClosing.Entry> cb) {
        fiscal(() -> {
            AxonProtocol.Wire w = null;
            try {
                if (!can("chiusure")) throw new Exception("Operatore senza permesso chiusure");
                if (!"AXON_DCR13".equals(fiscalModel())) throw new Exception("Solo per DCR13");
                String reason = fiscalUnavailableReason();
                if (reason != null) throw new Exception(reason);
                w = openWire(true);
                int n = FiscalClosing.dcr13Completed(w);
                int last = FiscalClosing.lastZNumber(db);
                if (n <= last) throw new Exception("Nessuna nuova chiusura Z rilevata sul Fiscal Core (ultima registrata n. " + last + ", contatore " + n + ").");
                FiscalClosing.Entry e = newClosing(FiscalClosing.Z, total, receipts);
                e.zNumber = n; e.state = FiscalClosing.DONE; e.detail = "Eseguita dal Fiscal Core, letta dal contatore i/";
                db.saveClosing(e);
                sendClosing(e);
                deliver(cb, e, null);
            } catch (Exception err) { deliver(cb, null, err); }
            finally { closeWire(w); }
        });
    }

    /** Sola lettura per la verifica manuale di un esito incerto. */
    public void readClosingState(Callback<String> cb) {
        fiscal(() -> {
            AxonProtocol.Wire w = null;
            try {
                String reason = fiscalUnavailableReason();
                if (reason != null) throw new Exception(reason);
                boolean dcr13 = "AXON_DCR13".equals(fiscalModel());
                w = openWire(dcr13);
                if (dcr13) { deliver(cb, "Chiusure Z completate (Fiscal Core): " + FiscalClosing.dcr13Completed(w), null); return; }
                String[] f = AxonProtocol.read(w, "X/");
                StringBuilder b = new StringBuilder("Stato: " + (f.length > 3 && "0".equals(f[3]) ? "nessun documento aperto" : "documento aperto/occupato"));
                if (f.length > 4) b.append("\nNumero ultimo documento: ").append(f[4]);
                if (w instanceof AxonHttpWire) try {
                    JSONObject last = ((AxonHttpWire) w).snapshot().getJSONObject("ej").getJSONObject("lastdoc");
                    b.append("\nGiornale elettronico: ultimo documento ").append(last.optString("docno")).append(" del periodo Z ").append(last.optString("zno"));
                } catch (Exception ignored) { b.append("\nGiornale elettronico non leggibile"); }
                deliver(cb, b.toString(), null);
            } catch (Exception err) { deliver(cb, null, err); }
            finally { closeWire(w); }
        });
    }

    public void reviewClosing(String id, boolean done, int zNumber, Callback<Void> cb) {
        fiscal(() -> {
            try {
                if (!can("chiusure")) throw new Exception("Operatore senza permesso chiusure");
                FiscalClosing.review(db, id, done, zNumber, operator == null ? "" : operator.optString("name"));
                for (FiscalClosing.Entry e : db.closings()) if (e.id.equals(id) && FiscalClosing.Z.equals(e.kind)) sendClosing(e);
                deliver(cb, null, null);
            } catch (Exception e) { deliver(cb, null, e); }
        });
    }

    private void sendClosing(FiscalClosing.Entry e) {
        try {
            String outcome = e.done() ? "DONE" : FiscalClosing.needsReview(e) ? "UNCERTAIN" : "FAILED";
            JSONObject d = new JSONObject().put("closingId", e.id).put("kind", e.kind).put("outcome", outcome).put("model", e.model)
                    .put("closingDate", e.day).put("total", e.total == null ? "0.00" : e.total).put("receiptsCount", e.receipts);
            if (e.zNumber > 0) d.put("zNumber", e.zNumber);
            if (e.detail != null) d.put("detail", e.detail);
            enqueue("fiscal.closing", d);
        } catch (Exception ignored) {}
    }

    public void reviewFiscal(String id, boolean emitted, String documentNumber, Callback<Void> cb) {
        fiscal(() -> {
            try {
                FiscalJournal.review(db, id, emitted, documentNumber);
                String who = operator == null ? "" : operator.optString("name");
                sendFiscalOutcome(db.entry(id), "Verifica manuale di " + who);
                deliver(cb, null, null);
            } catch (Exception e) { deliver(cb, null, e); }
        });
    }

    /** I campi testo null dei clienti diventano assenti: optString su JSON null restituisce "null". */
    static JSONObject cleanNulls(JSONObject snap) {
        org.json.JSONArray cs = snap.optJSONArray("customers");
        if (cs != null) for (int i = 0; i < cs.length(); i++) {
            JSONObject c = cs.optJSONObject(i); if (c == null) continue;
            java.util.List<String> drop = new java.util.ArrayList<>();
            for (java.util.Iterator<String> it = c.keys(); it.hasNext();) { String k = it.next(); if (c.isNull(k)) drop.add(k); }
            for (String k : drop) c.remove(k);
        }
        return snap;
    }
}
