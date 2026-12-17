package it.alphaprenota.postazione;

import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;

import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

/** SQLite locale: chiave/valore, istantanea sync, outbox, errori operazioni, registro fiscale. */
public final class Db extends SQLiteOpenHelper implements Outbox.Store, FiscalJournal.Store, FiscalClosing.Store {
    public Db(Context c) { super(c, "postazione.db", null, 3); }

    @Override
    public void onConfigure(SQLiteDatabase db) { db.enableWriteAheadLogging(); db.execSQL("PRAGMA synchronous=FULL"); }

    @Override
    public void onCreate(SQLiteDatabase db) {
        db.execSQL("CREATE TABLE kv (k TEXT PRIMARY KEY, v TEXT)");
        db.execSQL("CREATE TABLE outbox (seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE, type TEXT NOT NULL, operator_id TEXT, at TEXT NOT NULL, data TEXT NOT NULL)");
        db.execSQL("CREATE TABLE op_errors (seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT, type TEXT, error TEXT, at INTEGER, seen INTEGER DEFAULT 0)");
        db.execSQL("CREATE TABLE fiscal_journal (id TEXT PRIMARY KEY, appointment_id TEXT, model TEXT, state TEXT, detail TEXT, document_number TEXT, amount TEXT, method TEXT, created_at INTEGER)");
        createV2(db);
        createV3(db);
    }

    @Override
    public void onUpgrade(SQLiteDatabase db, int o, int n) {
        if (o < 2) createV2(db);
        if (o < 3) createV3(db);
    }

    static void createV3(SQLiteDatabase db) {
        db.execSQL("CREATE TABLE IF NOT EXISTS fiscal_closings (id TEXT PRIMARY KEY, data TEXT NOT NULL, created_at INTEGER)");
    }

    // ---- registro chiusure fiscali Z/X ----
    @Override
    public List<FiscalClosing.Entry> closings() {
        List<FiscalClosing.Entry> out = new ArrayList<>();
        try (Cursor c = getReadableDatabase().query("fiscal_closings", new String[]{"data"}, null, null, null, null, "created_at DESC")) {
            while (c.moveToNext()) try { out.add(FiscalClosing.Entry.of(new JSONObject(c.getString(0)))); } catch (Exception ignored) {}
        }
        return out;
    }

    @Override
    public synchronized void saveClosing(FiscalClosing.Entry e) {
        ContentValues cv = new ContentValues();
        cv.put("id", e.id); cv.put("data", e.json().toString()); cv.put("created_at", e.createdAt);
        getWritableDatabase().insertWithOnConflict("fiscal_closings", null, cv, SQLiteDatabase.CONFLICT_REPLACE);
    }

    static void createV2(SQLiteDatabase db) {
        db.execSQL("CREATE TABLE IF NOT EXISTS payments_log (id TEXT PRIMARY KEY, appointment_id TEXT, amount TEXT, method TEXT, operator TEXT, at INTEGER)");
    }

    // ---- incassi registrati da questa postazione (chiusura giornaliera) ----
    public void logPayment(String id, String appointmentId, String amount, String method, String operator) {
        ContentValues cv = new ContentValues();
        cv.put("id", id); cv.put("appointment_id", appointmentId); cv.put("amount", amount); cv.put("method", method); cv.put("operator", operator); cv.put("at", System.currentTimeMillis());
        getWritableDatabase().insertWithOnConflict("payments_log", null, cv, SQLiteDatabase.CONFLICT_IGNORE);
    }

    /** Incassi con istante in [from, to): righe {amount, method, operator, at, appointmentId}. */
    public List<String[]> payments(long from, long to) {
        List<String[]> out = new ArrayList<>();
        try (Cursor c = getReadableDatabase().rawQuery("SELECT amount,method,operator,at,appointment_id FROM payments_log WHERE at>=? AND at<? ORDER BY at", new String[]{String.valueOf(from), String.valueOf(to)})) {
            while (c.moveToNext()) out.add(new String[]{c.getString(0), c.getString(1), c.getString(2), String.valueOf(c.getLong(3)), c.getString(4)});
        }
        return out;
    }

    // ---- kv ----
    public String get(String k) {
        try (Cursor c = getReadableDatabase().rawQuery("SELECT v FROM kv WHERE k=?", new String[]{k})) { return c.moveToFirst() ? c.getString(0) : null; }
    }
    public void put(String k, String v) {
        if (v == null) { getWritableDatabase().delete("kv", "k=?", new String[]{k}); return; }
        ContentValues cv = new ContentValues(); cv.put("k", k); cv.put("v", v);
        getWritableDatabase().insertWithOnConflict("kv", null, cv, SQLiteDatabase.CONFLICT_REPLACE);
    }

    /** Cancellazione completa (dispositivo revocato). */
    public void wipe() {
        SQLiteDatabase db = getWritableDatabase();
        db.beginTransaction();
        try { for (String t : new String[]{"kv", "outbox", "op_errors", "fiscal_journal", "payments_log", "fiscal_closings"}) db.delete(t, null, null); db.setTransactionSuccessful(); }
        finally { db.endTransaction(); }
    }

    // ---- outbox ----
    @Override
    public synchronized boolean insert(String id, String type, String operatorId, String at, JSONObject data) {
        ContentValues cv = new ContentValues();
        cv.put("id", id); cv.put("type", type); cv.put("operator_id", operatorId); cv.put("at", at); cv.put("data", data.toString());
        return getWritableDatabase().insertWithOnConflict("outbox", null, cv, SQLiteDatabase.CONFLICT_IGNORE) != -1;
    }

    @Override
    public synchronized List<Outbox.Op> pending(int limit) {
        List<Outbox.Op> out = new ArrayList<>();
        try (Cursor c = getReadableDatabase().rawQuery("SELECT seq,id,type,operator_id,at,data FROM outbox ORDER BY seq LIMIT " + limit, null)) {
            while (c.moveToNext()) {
                try { out.add(new Outbox.Op(c.getLong(0), c.getString(1), c.getString(2), c.getString(3), c.getString(4), new JSONObject(c.getString(5)))); }
                catch (Exception ignored) {}
            }
        }
        return out;
    }

    public int pendingCount() {
        try (Cursor c = getReadableDatabase().rawQuery("SELECT COUNT(*) FROM outbox", null)) { return c.moveToFirst() ? c.getInt(0) : 0; }
    }

    @Override
    public synchronized void remove(String id) { getWritableDatabase().delete("outbox", "id=?", new String[]{id}); }

    @Override
    public void recordError(Outbox.Op op, String error) {
        ContentValues cv = new ContentValues();
        cv.put("id", op.id); cv.put("type", op.type); cv.put("error", error); cv.put("at", System.currentTimeMillis());
        getWritableDatabase().insert("op_errors", null, cv);
    }

    /** Errori non ancora mostrati; li marca come visti. */
    public List<String> takeUnseenErrors() {
        List<String> out = new ArrayList<>();
        try (Cursor c = getReadableDatabase().rawQuery("SELECT type,error FROM op_errors WHERE seen=0 ORDER BY seq", null)) {
            while (c.moveToNext()) out.add(Labels.opType(c.getString(0)) + ": " + c.getString(1));
        }
        ContentValues cv = new ContentValues(); cv.put("seen", 1);
        getWritableDatabase().update("op_errors", cv, "seen=0", null);
        return out;
    }

    // ---- registro fiscale ----
    @Override
    public FiscalJournal.Entry entry(String id) {
        List<FiscalJournal.Entry> l = query("id=?", new String[]{id});
        return l.isEmpty() ? null : l.get(0);
    }

    @Override
    public List<FiscalJournal.Entry> all() { return query(null, null); }

    private List<FiscalJournal.Entry> query(String where, String[] args) {
        List<FiscalJournal.Entry> out = new ArrayList<>();
        try (Cursor c = getReadableDatabase().query("fiscal_journal", new String[]{"id", "appointment_id", "model", "state", "detail", "document_number", "amount", "method", "created_at"}, where, args, null, null, "created_at DESC")) {
            while (c.moveToNext()) {
                FiscalJournal.Entry e = new FiscalJournal.Entry();
                e.id = c.getString(0); e.appointmentId = c.getString(1); e.model = c.getString(2); e.state = c.getString(3); e.detail = c.getString(4);
                e.documentNumber = c.getString(5); e.amount = c.getString(6); e.method = c.getString(7); e.createdAt = c.getLong(8);
                out.add(e);
            }
        }
        return out;
    }

    @Override
    public synchronized void save(FiscalJournal.Entry e) {
        ContentValues cv = new ContentValues();
        cv.put("id", e.id); cv.put("appointment_id", e.appointmentId); cv.put("model", e.model); cv.put("state", e.state); cv.put("detail", e.detail);
        cv.put("document_number", e.documentNumber); cv.put("amount", e.amount); cv.put("method", e.method); cv.put("created_at", e.createdAt);
        // insert/replace in WAL: al ritorno la transazione implicita è committata su disco
        getWritableDatabase().insertWithOnConflict("fiscal_journal", null, cv, SQLiteDatabase.CONFLICT_REPLACE);
    }
}
