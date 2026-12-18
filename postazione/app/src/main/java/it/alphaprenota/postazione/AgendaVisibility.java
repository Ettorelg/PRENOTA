package it.alphaprenota.postazione;

import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

/**
 * Appuntamenti annullati in agenda (incluse le prenotazioni con pagamento online scaduto, che diventano CANCELLED):
 * nascosti di default; se mostrati restano in secondo piano (disegnati per primi, quindi sotto quelli attivi)
 * e non contano per sovrapposizioni. I NO_SHOW restano sempre visibili.
 */
public final class AgendaVisibility {
    public static final String PREF = "agenda_prefs", KEY_SHOW_CANCELLED = "show_cancelled";

    private AgendaVisibility() {}

    public static boolean isCancelled(String status) { return "CANCELLED".equals(status); }

    /** Filtra (se non mostrati) e ordina: annullati prima, cosi' nella griglia finiscono dietro agli attivi. */
    public static List<JSONObject> forGrid(List<JSONObject> appts, boolean showCancelled) {
        List<JSONObject> cancelled = new ArrayList<>(), active = new ArrayList<>();
        for (JSONObject a : appts) (isCancelled(a.optString("status")) ? cancelled : active).add(a);
        List<JSONObject> out = new ArrayList<>();
        if (showCancelled) out.addAll(cancelled);
        out.addAll(active);
        return out;
    }

    /** Per elenchi: solo filtro, ordine originale. */
    public static List<JSONObject> forList(List<JSONObject> appts, boolean showCancelled) {
        if (showCancelled) return new ArrayList<>(appts);
        List<JSONObject> out = new ArrayList<>();
        for (JSONObject a : appts) if (!isCancelled(a.optString("status"))) out.add(a);
        return out;
    }
}
