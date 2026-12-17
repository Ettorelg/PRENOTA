package it.alphaprenota.postazione;

import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

import static it.alphaprenota.postazione.Ui.*;

/**
 * Storno di incassi (permesso "cassa.storno" o admin): incasso in denaro, seduta di pacchetto, pagamento con gift card/prepagata.
 * Richiede il server (operazione online, mai in coda). Il documento fiscale di annullo/reso si esegue sul registratore.
 */
final class ReversalScreens {
    private ReversalScreens() {}

    /** Riga storicizzata stornabile: positiva, non ancora stornata, non essa stessa uno storno. */
    static boolean reversible(JSONObject p) {
        return p != null && Money.of(p.optString("amount")).signum() > 0 && (p.isNull("reversedAt") || p.optString("reversedAt").isEmpty())
                && (p.isNull("reversalOf") || p.optString("reversalOf").isEmpty());
    }

    static String describe(MainActivity m, JSONObject p) {
        boolean reversal = Money.of(p.optString("amount")).signum() < 0;
        String reason = p.isNull("reversalReason") ? "" : p.optString("reversalReason");
        return m.fmtDayTime(p.optString("paidAt")) + " · " + (reversal ? "Storno " : "") + Money.fmt(p.optString("amount")) + " · " + Labels.method(p.optString("method"))
                + (!reversal && !p.isNull("reversedAt") && !p.optString("reversedAt").isEmpty() ? " · stornato" : "")
                + (reason.isEmpty() ? (p.isNull("note") || p.optString("note").isEmpty() ? "" : " · " + p.optString("note")) : " · motivo: " + reason);
    }

    /** Elenco incassi di un appuntamento (dalla scheda cliente del server) con pulsante Storna. */
    static void forAppointment(MainActivity m, String appointmentId, String customerId) {
        Engine e = m.engine;
        MainActivity.Sheet sh = m.newSheet("Storna un incasso");
        LinearLayout list = vbox(m);
        sh.box.addView(list);
        list.addView(text(m, "Caricamento incassi…", 14, MUTED, false));
        e.read("/api/postazioni/clienti/" + Engine.q(customerId), (r, err) -> {
            list.removeAllViews();
            if (err != null) { list.addView(text(m, "Serve la connessione al server: " + MainActivity.friendly(err), 14, DANGER, false)); return; }
            JSONArray pa = r.optJSONArray("payments");
            int shown = 0;
            for (int i = 0; pa != null && i < pa.length(); i++) {
                JSONObject p = pa.optJSONObject(i);
                if (p == null || !appointmentId.equals(p.optString("appointmentId"))) continue;
                shown++;
                list.addView(text(m, describe(m, p), 14, TEXT, false));
                if (reversible(p)) {
                    Button b = secondary(m, "Storna " + Money.fmt(p.optString("amount")));
                    b.setTag("reverse-" + p.optString("id"));
                    b.setOnClickListener(v -> { sh.dialog.dismiss(); reverse(m, p, null); });
                    list.addView(b, lpm(-1, -2, dp(m, 2)));
                }
            }
            if (shown == 0) list.addView(text(m, "Nessun incasso registrato per questo appuntamento.", 14, MUTED, false));
        });
        m.closeButton(sh);
        sh.dialog.show();
    }

    /** Chiede il motivo e invia payment.reverse; al termine mostra rimborso e promemoria fiscale. */
    static void reverse(MainActivity m, JSONObject payment, Runnable done) {
        Engine e = m.engine;
        if (!(e.can("cassa.storno") || e.isAdmin())) { m.toast("Permesso cassa.storno mancante"); return; }
        String method = payment.optString("method");
        MainActivity.Sheet sh = m.newSheet("Storno " + Money.fmt(payment.optString("amount")) + " · " + Labels.method(method));
        sh.box.addView(text(m, CashLog.money(method)
                ? "L'incasso viene annullato e il residuo torna da incassare. Restituisci " + Money.fmt(payment.optString("amount")) + " al cliente."
                : "PACKAGE".equals(method) ? "La seduta torna disponibile nel pacchetto del cliente." : "L'importo torna sul saldo della carta.", 14, TEXT, false));
        EditText reason = m.field(sh.box, "Motivo dello storno (obbligatorio)", "", MainActivity.T_TEXT);
        reason.setTag("reverse-reason");
        TextView err = text(m, "", 15, DANGER, false);
        sh.box.addView(err);
        Button ok = button(m, "Conferma storno", DANGER, WHITE);
        ok.setTag("reverse-confirm");
        ok.setOnClickListener(v -> {
            String why = reason.getText().toString().trim();
            if (why.length() < 3) { err.setText("Indica il motivo (almeno 3 caratteri)"); return; }
            try {
                ok.setEnabled(false);
                e.submit("payment.reverse", new JSONObject().put("paymentId", payment.getString("id")).put("reason", why), (r, ex) -> {
                    ok.setEnabled(true);
                    if (ex != null) { err.setText(MainActivity.friendly(ex)); return; }
                    if (!r.optBoolean("ok")) { err.setText(r.optString("error")); return; }
                    sh.dialog.dismiss();
                    e.syncAsync(null);
                    m.alert("Storno registrato", outcome(r.optJSONObject("result")));
                    if (done != null) done.run();
                });
            } catch (Exception ex) { ok.setEnabled(true); err.setText(ex.getMessage()); }
        });
        sh.box.addView(ok, lpm(-1, -2, dp(m, 4)));
        m.closeButton(sh);
        sh.dialog.show();
    }

    /** Testo di esito (logica pura per i test). */
    static String outcome(JSONObject r) {
        if (r == null) return "Storno registrato.";
        StringBuilder sb = new StringBuilder();
        if (Money.of(r.optString("refundToCustomer", "0")).signum() > 0) sb.append("Restituisci al cliente ").append(Money.fmt(r.optString("refundToCustomer"))).append(".\n");
        if (r.has("sessionsUsed") && !r.isNull("sessionsUsed")) sb.append("Seduta restituita al pacchetto (usate ").append(r.optInt("sessionsUsed")).append(").\n");
        if (r.has("balance") && !r.isNull("balance")) sb.append("Nuovo saldo carta: ").append(Money.fmt(r.optString("balance"))).append(".\n");
        sb.append("Pagato ora: ").append(Money.fmt(r.optString("amountPaid", "0"))).append(".");
        if (!r.isNull("fiscalAction") && !r.optString("fiscalAction").isEmpty())
            sb.append("\n\nSCONTRINO GIÀ EMESSO: esegui l'annullo o il reso dal registratore telematico (con numero Z e numero documento dello scontrino originale). L'app non invia questo documento.");
        return sb.toString();
    }
}
