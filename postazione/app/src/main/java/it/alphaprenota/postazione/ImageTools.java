package it.alphaprenota.postazione;

import android.content.ContentResolver;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Matrix;
import android.net.Uri;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;

/** Riduzione e compressione delle foto prima del caricamento (il server accetta JPG/PNG/WebP fino a 5 MB). */
final class ImageTools {
    private ImageTools() {}

    static final int MAX_UPLOAD_BYTES = 4_500_000; // margine sotto i 5 MB del server
    static final int MAX_INPUT_BYTES = 40 * 1024 * 1024;

    /** Lato massimo consigliato per tipo di immagine. */
    static int maxSide(String kind) { return "logo".equals(kind) ? 800 : 1920; }

    /** Potenza di 2 per la decodifica ridotta (logica pura): il lato maggiore resta >= max. */
    static int sampleSize(int w, int h, int max) {
        int s = 1;
        while (Math.max(w, h) / (s * 2) >= max) s *= 2;
        return s;
    }

    /** Dimensioni finali che stanno in max x max mantenendo le proporzioni (logica pura). */
    static int[] fit(int w, int h, int max) {
        if (w <= max && h <= max) return new int[]{w, h};
        double r = Math.min((double) max / w, (double) max / h);
        return new int[]{Math.max(1, (int) Math.round(w * r)), Math.max(1, (int) Math.round(h * r))};
    }

    static byte[] readAll(InputStream in) throws Exception {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buf = new byte[16384]; int n;
        while ((n = in.read(buf)) != -1) { out.write(buf, 0, n); if (out.size() > MAX_INPUT_BYTES) throw new Exception("Immagine troppo grande"); }
        return out.toByteArray();
    }

    /** Decodifica ridotta (per anteprime). */
    static Bitmap decode(byte[] bytes, int maxSide) {
        BitmapFactory.Options o = new BitmapFactory.Options();
        o.inJustDecodeBounds = true;
        BitmapFactory.decodeByteArray(bytes, 0, bytes.length, o);
        if (o.outWidth <= 0 || o.outHeight <= 0) return null;
        BitmapFactory.Options d = new BitmapFactory.Options();
        d.inSampleSize = sampleSize(o.outWidth, o.outHeight, maxSide);
        Bitmap b = BitmapFactory.decodeByteArray(bytes, 0, bytes.length, d);
        if (b == null) return null;
        int[] f = fit(b.getWidth(), b.getHeight(), maxSide);
        return f[0] == b.getWidth() && f[1] == b.getHeight() ? b : Bitmap.createScaledBitmap(b, f[0], f[1], true);
    }

    /** Rotazione EXIF in gradi (0 se assente). */
    static int rotation(byte[] bytes) {
        try {
            android.media.ExifInterface x = new android.media.ExifInterface(new java.io.ByteArrayInputStream(bytes));
            switch (x.getAttributeInt(android.media.ExifInterface.TAG_ORIENTATION, android.media.ExifInterface.ORIENTATION_NORMAL)) {
                case android.media.ExifInterface.ORIENTATION_ROTATE_90: return 90;
                case android.media.ExifInterface.ORIENTATION_ROTATE_180: return 180;
                case android.media.ExifInterface.ORIENTATION_ROTATE_270: return 270;
                default: return 0;
            }
        } catch (Exception e) { return 0; }
    }

    /** Foto dalla galleria o dalla fotocamera → JPEG ridotto, raddrizzato e sotto il limite del server. */
    static byte[] prepare(ContentResolver cr, Uri uri, int maxSide) throws Exception {
        byte[] raw;
        try (InputStream in = cr.openInputStream(uri)) {
            if (in == null) throw new Exception("Immagine non leggibile");
            raw = readAll(in);
        }
        return prepare(raw, maxSide);
    }

    static byte[] prepare(byte[] raw, int maxSide) throws Exception {
        Bitmap b = decode(raw, maxSide);
        if (b == null) throw new Exception("Formato immagine non supportato");
        int rot = rotation(raw);
        if (rot != 0) {
            Matrix m = new Matrix(); m.postRotate(rot);
            b = Bitmap.createBitmap(b, 0, 0, b.getWidth(), b.getHeight(), m, true);
        }
        if (b.hasAlpha()) { // JPEG senza trasparenza: sfondo bianco (loghi PNG)
            Bitmap w = Bitmap.createBitmap(b.getWidth(), b.getHeight(), Bitmap.Config.ARGB_8888);
            android.graphics.Canvas c = new android.graphics.Canvas(w);
            c.drawColor(0xFFFFFFFF);
            c.drawBitmap(b, 0, 0, null);
            b = w;
        }
        for (int q = 85; ; q -= 10) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            b.compress(Bitmap.CompressFormat.JPEG, q, out);
            if (out.size() <= MAX_UPLOAD_BYTES || q <= 45) {
                if (out.size() > MAX_UPLOAD_BYTES) throw new Exception("Immagine troppo pesante anche dopo la compressione");
                return out.toByteArray();
            }
        }
    }
}
