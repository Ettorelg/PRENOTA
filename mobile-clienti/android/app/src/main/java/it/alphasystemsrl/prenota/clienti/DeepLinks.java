package it.alphasystemsrl.prenota.clienti;

import android.content.Context;
import android.content.pm.PackageManager;
import android.os.Build;

import java.net.URI;
import java.util.regex.Pattern;

/** Link ai saloni (App Link https://prenota.alphasystemsrl.it/s/… o schema dell'app) e origine dell'installazione. */
public final class DeepLinks {
    public static final String HOST = "prenota.alphasystemsrl.it";
    public static final String SCHEME = "it.alphasystemsrl.prenota.clienti";
    private static final Pattern SLUG = Pattern.compile("^[a-z0-9][a-z0-9-]{0,79}$");

    private DeepLinks() {}

    /** Slug del salone contenuto nel link, oppure null se il link non è di un salone. */
    public static String salonSlug(String link) {
        if (link == null) return null;
        try {
            URI uri = new URI(link.trim());
            String path = uri.getPath() == null ? "" : uri.getPath();
            String candidate = null;
            if ("https".equals(uri.getScheme()) && HOST.equals(uri.getHost()) && path.startsWith("/s/")) {
                candidate = path.substring(3).split("/")[0];
            } else if (SCHEME.equals(uri.getScheme()) && "s".equals(uri.getHost())) {
                candidate = path.replaceFirst("^/", "").split("/")[0];
            }
            return candidate != null && SLUG.matcher(candidate).matches() ? candidate : null;
        } catch (Exception e) {
            return null;
        }
    }

    @SuppressWarnings("deprecation")
    static boolean installedFromPlayStore(Context context) {
        try {
            PackageManager pm = context.getPackageManager();
            String installer = Build.VERSION.SDK_INT >= 30
                    ? pm.getInstallSourceInfo(context.getPackageName()).getInstallingPackageName()
                    : pm.getInstallerPackageName(context.getPackageName());
            return "com.android.vending".equals(installer);
        } catch (Exception e) {
            return false;
        }
    }
}
