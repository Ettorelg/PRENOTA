package it.alphaprenota.postazione;

import android.graphics.Bitmap;

import com.google.zxing.BarcodeFormat;
import com.google.zxing.EncodeHintType;
import com.google.zxing.common.BitMatrix;
import com.google.zxing.qrcode.QRCodeWriter;
import com.google.zxing.qrcode.decoder.ErrorCorrectionLevel;

import java.util.EnumMap;
import java.util.Map;

/** QR code del link di prenotazione (ZXing core, Apache-2.0). */
final class BookingQr {
    private BookingQr() {}

    /** Matrice QR (logica pura, testata su JVM): true = modulo scuro. Include il margine di 4 moduli. */
    static boolean[][] matrix(String text) throws Exception {
        Map<EncodeHintType, Object> hints = new EnumMap<>(EncodeHintType.class);
        hints.put(EncodeHintType.ERROR_CORRECTION, ErrorCorrectionLevel.M);
        hints.put(EncodeHintType.MARGIN, 4);
        hints.put(EncodeHintType.CHARACTER_SET, "UTF-8");
        BitMatrix bm = new QRCodeWriter().encode(text, BarcodeFormat.QR_CODE, 0, 0, hints);
        boolean[][] out = new boolean[bm.getHeight()][bm.getWidth()];
        for (int y = 0; y < bm.getHeight(); y++) for (int x = 0; x < bm.getWidth(); x++) out[y][x] = bm.get(x, y);
        return out;
    }

    static Bitmap bitmap(String text, int sizePx) throws Exception {
        boolean[][] m = matrix(text);
        int n = m.length, scale = Math.max(1, sizePx / n), side = n * scale;
        int[] px = new int[side * side];
        for (int y = 0; y < side; y++) for (int x = 0; x < side; x++) px[y * side + x] = m[y / scale][x / scale] ? 0xFF000000 : 0xFFFFFFFF;
        return Bitmap.createBitmap(px, side, side, Bitmap.Config.ARGB_8888);
    }
}
