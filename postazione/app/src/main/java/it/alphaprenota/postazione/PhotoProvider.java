package it.alphaprenota.postazione;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.database.Cursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;

import java.io.File;
import java.io.FileNotFoundException;

/**
 * Fornisce all'app fotocamera un unico file temporaneo in cui salvare lo scatto (MediaStore.ACTION_IMAGE_CAPTURE + EXTRA_OUTPUT).
 * Non esportato: l'accesso passa solo dai permessi concessi sull'URI dell'Intent (come FileProvider, senza AndroidX).
 */
public final class PhotoProvider extends ContentProvider {
    static final String PATH = "capture.jpg";

    static String authority(android.content.Context c) { return c.getPackageName() + ".photos"; }
    static Uri uri(android.content.Context c) { return Uri.parse("content://" + authority(c) + "/" + PATH); }
    static File file(android.content.Context c) {
        File dir = new File(c.getCacheDir(), "camera");
        //noinspection ResultOfMethodCallIgnored
        dir.mkdirs();
        return new File(dir, PATH);
    }

    @Override public boolean onCreate() { return true; }

    @Override public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        if (!PATH.equals(uri.getLastPathSegment()) || uri.getPathSegments().size() != 1) throw new FileNotFoundException(uri.toString());
        File f = file(getContext());
        return ParcelFileDescriptor.open(f, ParcelFileDescriptor.parseMode(mode));
    }

    @Override public String getType(Uri uri) { return "image/jpeg"; }
    @Override public Cursor query(Uri u, String[] p, String s, String[] a, String o) { return null; }
    @Override public Uri insert(Uri u, ContentValues v) { return null; }
    @Override public int delete(Uri u, String s, String[] a) { return 0; }
    @Override public int update(Uri u, ContentValues v, String s, String[] a) { return 0; }
}
