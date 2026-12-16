package it.alphaprenota.postazione;

import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.ServiceConnection;
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.Message;
import android.os.Messenger;

import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;

/**
 * Canale verso il Fiscal Core della DCR13/C80 integrata (servizio com.apesse.d1.fiscal_core.FiscalCoreService,
 * Messenger what=1, Bundle "cmd"). Porting di AlphaMenu Dcr13Platform.Channel: un comando alla volta,
 * risposta attesa max 30s, nessun reinvio.
 */
public final class Dcr13Wire implements AxonProtocol.Wire, AutoCloseable {
    private static final Semaphore WIRE = new Semaphore(1, true);
    private final Context context;
    private final CountDownLatch ready = new CountDownLatch(1);
    private final ArrayBlockingQueue<String> replies = new ArrayBlockingQueue<>(1);
    private volatile Messenger remote;
    private volatile boolean closed;
    private boolean bound;

    private final Messenger callback = new Messenger(new Handler(Looper.getMainLooper()) {
        @Override public void handleMessage(Message m) {
            if (m.what == 1 && !closed) { String d = m.getData().getString("cmd"); replies.offer(d == null ? "" : d); }
        }
    });

    private final ServiceConnection connection = new ServiceConnection() {
        public void onServiceConnected(ComponentName n, IBinder b) { remote = new Messenger(b); ready.countDown(); }
        public void onServiceDisconnected(ComponentName n) { remote = null; }
        public void onNullBinding(ComponentName n) { ready.countDown(); }
    };

    public Dcr13Wire(Context c) throws Exception {
        if (Looper.myLooper() == Looper.getMainLooper()) throw new Exception("DCR13 richiesta sul thread principale");
        context = c.getApplicationContext();
        if (!WIRE.tryAcquire(5, TimeUnit.SECONDS)) throw new Exception("Fiscal Core occupato: nessun comando inviato");
        try {
            Intent i = new Intent().setComponent(new ComponentName(Engine.DCR13_PACKAGE, "com.apesse.d1.fiscal_core.FiscalCoreService"));
            bound = context.bindService(i, connection, 0);
            if (!bound || !ready.await(5, TimeUnit.SECONDS) || remote == null) throw new Exception("Fiscal Core non attivo o non raggiungibile sul dispositivo");
        } catch (Exception e) {
            close();
            throw e;
        }
    }

    @Override
    public String request(String packet) throws Exception {
        Messenger r = remote;
        if (closed || r == null) throw new Exception("Collegamento Fiscal Core interrotto");
        if (packet == null || packet.length() > 2048 || !packet.endsWith("/") || packet.indexOf('\n') >= 0 || packet.indexOf('\r') >= 0)
            throw new Exception("Pacchetto Fiscal Core non valido");
        if (!replies.isEmpty()) throw new Exception("Risposta Fiscal Core inattesa: invio bloccato");
        Message m = Message.obtain();
        m.what = 1; m.replyTo = callback;
        Bundle data = new Bundle(); data.putString("cmd", packet); m.setData(data);
        r.send(m);
        String reply = replies.poll(30, TimeUnit.SECONDS);
        if (reply == null) throw new Exception("Esito Fiscal Core non ricevuto: nessun reinvio automatico");
        return reply;
    }

    @Override
    public void close() {
        if (closed) return;
        closed = true; remote = null;
        if (bound) try { context.unbindService(connection); } catch (Exception ignored) {}
        WIRE.release();
    }
}
