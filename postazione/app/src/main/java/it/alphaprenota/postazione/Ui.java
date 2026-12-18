package it.alphaprenota.postazione;

import android.content.Context;
import android.content.res.ColorStateList;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.RippleDrawable;
import android.text.InputType;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;

/** Piccola libreria di viste costruite da codice (stile AlphaMenu: niente XML di layout). */
public final class Ui {
    public static final int BRAND = 0xFF6F5145, BG = 0xFFF5F6F8, TEXT = 0xFF1F2328, MUTED = 0xFF6B7280, LINE = 0xFFE3E5E8, WHITE = 0xFFFFFFFF, DANGER = 0xFFC62828;
    /** Verde "soldi/fatto" (Incassa, Completato) e blu "Arrivato": stessi colori in tutta l'app. */
    public static final int OK = 0xFF2E7D32, INFO = 0xFF1E88E5, BRAND_SOFT = 0xFFF3ECE9;

    private Ui() {}

    public static int dp(Context c, float v) { return Math.round(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, c.getResources().getDisplayMetrics())); }

    public static boolean tablet(Context c) { return c.getResources().getConfiguration().smallestScreenWidthDp >= 600; }

    public static GradientDrawable round(int color, float radiusPx, int stroke, int strokeColor) {
        GradientDrawable d = new GradientDrawable(); d.setColor(color); d.setCornerRadius(radiusPx);
        if (stroke > 0) d.setStroke(stroke, strokeColor);
        return d;
    }

    public static TextView text(Context c, String s, float sp, int color, boolean bold) {
        TextView t = new TextView(c); t.setText(s); t.setTextSize(sp); t.setTextColor(color);
        if (bold) t.setTypeface(Typeface.DEFAULT_BOLD);
        return t;
    }

    public static Button button(Context c, String label, int bg, int fg) {
        Button b = new Button(c);
        b.setText(label); b.setAllCaps(false); b.setTextSize(16); b.setTextColor(fg);
        b.setMinHeight(dp(c, 56)); b.setMinimumHeight(dp(c, 56));
        b.setPadding(dp(c, 18), 0, dp(c, 18), 0);
        b.setBackground(new RippleDrawable(ColorStateList.valueOf(0x33000000), round(bg, dp(c, 10), bg == WHITE ? dp(c, 1) : 0, LINE), null));
        b.setStateListAnimator(null);
        return b;
    }

    public static Button primary(Context c, String label) { return button(c, label, BRAND, WHITE); }
    public static Button secondary(Context c, String label) { return button(c, label, WHITE, TEXT); }

    /** Azione principale della schermata: alta 64dp, testo grande in grassetto. */
    public static Button big(Context c, String label, int bg) {
        Button b = button(c, label, bg, WHITE);
        b.setTextSize(20); b.setTypeface(Typeface.DEFAULT_BOLD);
        b.setMinHeight(dp(c, 64)); b.setMinimumHeight(dp(c, 64));
        return b;
    }

    /** Pulsante "a scelta" (metodo di pagamento, filtri): pieno quando selezionato, bordato altrimenti. */
    public static void choice(Context c, Button b, boolean selected) {
        b.setSelected(selected);
        b.setTextColor(selected ? WHITE : TEXT);
        b.setTypeface(selected ? Typeface.DEFAULT_BOLD : Typeface.DEFAULT);
        b.setBackground(new RippleDrawable(ColorStateList.valueOf(0x33000000), round(selected ? BRAND : WHITE, dp(c, 10), dp(c, selected ? 0 : 1), LINE), null));
    }

    /** Intestazione di un passo numerato (es. "1  Cliente"). */
    public static LinearLayout step(Context c, int n, String title) {
        LinearLayout h = hbox(c);
        TextView num = text(c, String.valueOf(n), 15, WHITE, true);
        num.setGravity(Gravity.CENTER);
        num.setBackground(round(BRAND, dp(c, 14), 0, 0));
        h.addView(num, lp(dp(c, 28), dp(c, 28)));
        TextView t = text(c, title, 18, TEXT, true);
        t.setPadding(dp(c, 10), 0, 0, 0);
        h.addView(t, weight(1));
        h.setPadding(0, dp(c, 16), 0, dp(c, 6));
        return h;
    }

    public static EditText input(Context c, String hint, int type) {
        EditText e = new EditText(c); e.setHint(hint); e.setInputType(type); e.setTextSize(18); e.setSingleLine(type != (InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_MULTI_LINE));
        e.setPadding(dp(c, 14), dp(c, 12), dp(c, 14), dp(c, 12));
        e.setBackground(round(WHITE, dp(c, 10), dp(c, 1), LINE));
        return e;
    }

    public static LinearLayout vbox(Context c) { LinearLayout l = new LinearLayout(c); l.setOrientation(LinearLayout.VERTICAL); return l; }
    public static LinearLayout hbox(Context c) { LinearLayout l = new LinearLayout(c); l.setOrientation(LinearLayout.HORIZONTAL); l.setGravity(Gravity.CENTER_VERTICAL); return l; }

    public static LinearLayout.LayoutParams lp(int w, int h) { return new LinearLayout.LayoutParams(w, h); }
    public static LinearLayout.LayoutParams lpm(int w, int h, int margin) { LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(w, h); p.setMargins(margin, margin, margin, margin); return p; }
    public static LinearLayout.LayoutParams weight(float w) { return new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, w); }

    public static View card(Context c, View content) {
        content.setBackground(round(WHITE, dp(c, 12), dp(c, 1), LINE));
        content.setPadding(dp(c, 16), dp(c, 14), dp(c, 16), dp(c, 14));
        return content;
    }

    public static View gap(Context c, int dp) { View v = new View(c); v.setLayoutParams(new LinearLayout.LayoutParams(dp(c, dp), dp(c, dp))); return v; }

    public static int alpha(int color, int a) { return Color.argb(a, Color.red(color), Color.green(color), Color.blue(color)); }

    /** Avviso importante del cliente (es. allergie): fascia rossa ben visibile. */
    public static TextView alertBanner(Context c, String message) {
        TextView t = text(c, "⚠  " + message, 16, 0xFF8A1C1C, true);
        t.setTag("customer-alert");
        t.setBackground(round(0xFFFDECEA, dp(c, 10), dp(c, 1), 0xFFE57373));
        t.setPadding(dp(c, 12), dp(c, 10), dp(c, 12), dp(c, 10));
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        p.topMargin = dp(c, 8); p.bottomMargin = dp(c, 4);
        t.setLayoutParams(p);
        return t;
    }

    /** Testo "vuoto" se null/"null" (JSON). */
    public static String str(org.json.JSONObject o, String k) { return o == null || o.isNull(k) ? "" : o.optString(k); }
}
