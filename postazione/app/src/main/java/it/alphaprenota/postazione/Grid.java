package it.alphaprenota.postazione;

import android.content.Context;
import android.view.View;
import android.view.ViewGroup;

/**
 * Griglia responsiva: il numero di colonne dipende dalla larghezza disponibile
 * (ogni cella almeno minCellDp), celle di pari larghezza, righe alte quanto la cella più alta.
 * Così le tessere KPI e i pulsanti di periodo vanno a capo invece di schiacciarsi.
 */
public final class Grid extends ViewGroup {
    private final int minCell, gap, maxCols;

    public Grid(Context c, int minCellDp, int gapDp, int maxCols) {
        super(c);
        minCell = Ui.dp(c, minCellDp); gap = Ui.dp(c, gapDp); this.maxCols = Math.max(1, maxCols);
    }

    int columns(int width) {
        int visible = 0;
        for (int i = 0; i < getChildCount(); i++) if (getChildAt(i).getVisibility() != GONE) visible++;
        int cols = Math.max(1, (width + gap) / (minCell + gap));
        return Math.max(1, Math.min(Math.min(cols, maxCols), Math.max(1, visible)));
    }

    @Override protected void onMeasure(int wSpec, int hSpec) {
        int width = MeasureSpec.getSize(wSpec);
        if (MeasureSpec.getMode(wSpec) == MeasureSpec.UNSPECIFIED) width = minCell * Math.min(maxCols, Math.max(1, getChildCount()));
        int inner = width - getPaddingLeft() - getPaddingRight();
        int cols = columns(inner);
        int cellW = (inner - gap * (cols - 1)) / cols;
        int height = 0, rowH = 0, col = 0;
        for (int i = 0; i < getChildCount(); i++) {
            View v = getChildAt(i);
            if (v.getVisibility() == GONE) continue;
            v.measure(MeasureSpec.makeMeasureSpec(cellW, MeasureSpec.EXACTLY), MeasureSpec.makeMeasureSpec(0, MeasureSpec.UNSPECIFIED));
            rowH = Math.max(rowH, v.getMeasuredHeight());
            if (++col == cols) { height += rowH + gap; rowH = 0; col = 0; }
        }
        if (col > 0) height += rowH + gap;
        if (height > 0) height -= gap;
        // seconda passata: celle della stessa riga alla stessa altezza
        col = 0; int start = 0; rowH = 0;
        for (int i = 0; i <= getChildCount(); i++) {
            View v = i < getChildCount() ? getChildAt(i) : null;
            if (v != null && v.getVisibility() == GONE) continue;
            if (v != null) { rowH = Math.max(rowH, v.getMeasuredHeight()); col++; }
            if (col == cols || (v == null && col > 0)) {
                for (int k = start; k < (v == null ? getChildCount() : i + 1); k++) {
                    View x = getChildAt(k);
                    if (x.getVisibility() != GONE && x.getMeasuredHeight() != rowH)
                        x.measure(MeasureSpec.makeMeasureSpec(cellW, MeasureSpec.EXACTLY), MeasureSpec.makeMeasureSpec(rowH, MeasureSpec.EXACTLY));
                }
                start = i + 1; col = 0; rowH = 0;
            }
        }
        setMeasuredDimension(width, height + getPaddingTop() + getPaddingBottom());
    }

    @Override protected void onLayout(boolean changed, int l, int t, int r, int b) {
        int inner = r - l - getPaddingLeft() - getPaddingRight();
        int cols = columns(inner);
        int cellW = (inner - gap * (cols - 1)) / cols;
        int x = getPaddingLeft(), y = getPaddingTop(), col = 0, rowH = 0;
        for (int i = 0; i < getChildCount(); i++) {
            View v = getChildAt(i);
            if (v.getVisibility() == GONE) continue;
            v.layout(x, y, x + cellW, y + v.getMeasuredHeight());
            rowH = Math.max(rowH, v.getMeasuredHeight());
            if (++col == cols) { col = 0; x = getPaddingLeft(); y += rowH + gap; rowH = 0; }
            else x += cellW + gap;
        }
    }
}
