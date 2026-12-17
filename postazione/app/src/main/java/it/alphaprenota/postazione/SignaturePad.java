package it.alphaprenota.postazione;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Path;
import android.view.MotionEvent;
import android.view.View;

import java.io.ByteArrayOutputStream;

/** Area di firma a mano libera: tratti neri su fondo bianco, esportati in PNG. */
public final class SignaturePad extends View {
    private final Path path = new Path();
    private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint border = new Paint(Paint.ANTI_ALIAS_FLAG);
    private int points;
    private float minX = Float.MAX_VALUE, minY = Float.MAX_VALUE, maxX = -1, maxY = -1;
    private Runnable onChange;

    public SignaturePad(Context c) {
        super(c);
        paint.setColor(Color.BLACK);
        paint.setStyle(Paint.Style.STROKE);
        paint.setStrokeCap(Paint.Cap.ROUND);
        paint.setStrokeJoin(Paint.Join.ROUND);
        paint.setStrokeWidth(Ui.dp(c, 2.5f));
        border.setColor(0xFFBDBDBD);
        border.setStyle(Paint.Style.STROKE);
        border.setStrokeWidth(Ui.dp(c, 1));
        setBackgroundColor(Color.WHITE);
        setContentDescription("Area firma");
    }

    void setOnChange(Runnable r) { onChange = r; }

    @Override protected void onDraw(Canvas canvas) {
        canvas.drawRect(0, 0, getWidth() - 1, getHeight() - 1, border);
        float y = getHeight() * 0.75f;
        canvas.drawLine(getWidth() * 0.06f, y, getWidth() * 0.94f, y, border);
        canvas.drawPath(path, paint);
    }

    @Override public boolean onTouchEvent(MotionEvent e) {
        float x = e.getX(), y = e.getY();
        switch (e.getActionMasked()) {
            case MotionEvent.ACTION_DOWN: getParent().requestDisallowInterceptTouchEvent(true); path.moveTo(x, y); add(x, y); break;
            case MotionEvent.ACTION_MOVE: for (int i = 0; i < e.getHistorySize(); i++) { path.lineTo(e.getHistoricalX(i), e.getHistoricalY(i)); add(e.getHistoricalX(i), e.getHistoricalY(i)); } path.lineTo(x, y); add(x, y); break;
            case MotionEvent.ACTION_UP: path.lineTo(x, y); add(x, y); getParent().requestDisallowInterceptTouchEvent(false); if (onChange != null) onChange.run(); break;
            default: return false;
        }
        invalidate();
        return true;
    }

    private void add(float x, float y) { points++; minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y); }

    /** Vuota o troppo piccola per essere una firma (un tocco, un puntino). */
    public boolean isEmpty() { return points < 8 || (maxX - minX) < Ui.dp(getContext(), 24) && (maxY - minY) < Ui.dp(getContext(), 24); }

    public void clear() { path.reset(); points = 0; minX = minY = Float.MAX_VALUE; maxX = maxY = -1; invalidate(); if (onChange != null) onChange.run(); }

    /** Firma in PNG (larghezza massima 900 px), solo tratti su fondo bianco. */
    public byte[] toPng() {
        int w = Math.max(1, getWidth()), h = Math.max(1, getHeight());
        float scale = Math.min(1f, 900f / w);
        Bitmap b = Bitmap.createBitmap(Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale)), Bitmap.Config.ARGB_8888);
        Canvas c = new Canvas(b);
        c.drawColor(Color.WHITE);
        c.scale(scale, scale);
        c.drawPath(path, paint);
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        b.compress(Bitmap.CompressFormat.PNG, 100, out);
        b.recycle();
        return out.toByteArray();
    }
}
