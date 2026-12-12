package com.lastmc.mobile;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

/**
 * LastMC Mobil — PC launcher'ın mobil istemci kabuğu.
 *
 * Arayüz tamamen cihaz içinde (assets) çalışır: internet gerekmez, açılış anında.
 * Sunucu durumu, sürümler ve duyurular WebView içindeki hafif sayfadan gelir.
 * Gerçek Java Minecraft oynatmak için PojavLauncher motoruna devredilir (net.kdt.pojavlaunch).
 */
public class MainActivity extends Activity {

    private static final String POJAV_PACKAGE = "net.kdt.pojavlaunch";
    private static final String SERVER = "oyna.lastm.com.tr";
    private static final int SERVER_PORT = 25565;

    private WebView web;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        Window window = getWindow();
        window.setStatusBarColor(Color.parseColor("#08090B"));
        window.setNavigationBarColor(Color.parseColor("#08090B"));
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            window.getAttributes().layoutInDisplayCutoutMode =
                    WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
        }

        web = new WebView(this);
        web.setBackgroundColor(Color.parseColor("#08090B"));
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(true);
        s.setAllowContentAccess(false);
        s.setCacheMode(WebSettings.LOAD_CACHE_ELSE_NETWORK);
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        s.setTextZoom(100);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        }

        web.addJavascriptInterface(new Bridge(), "LastMCAndroid");
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return handleUrl(request.getUrl().toString());
            }

            @Override
            @SuppressWarnings("deprecation")
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                return handleUrl(url);
            }
        });

        web.loadUrl("file:///android_asset/index.html");
        setContentView(web);
    }

    /** lastmc://pojav gibi iç bağlantılar + dış https bağlantıları güvenli şekilde açar. */
    private boolean handleUrl(String url) {
        if (url == null) return false;
        if (url.startsWith("lastmc://pojav")) {
            openPojav();
            return true;
        }
        if (url.startsWith("http://") || url.startsWith("https://")) {
            try {
                startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
            } catch (ActivityNotFoundException ignored) {
                toast("Tarayıcı bulunamadı");
            }
            return true;
        }
        return url.startsWith("file://");
    }

    /** PojavLauncher kuruluysa açar; değilse indirme sayfasına yönlendirir. */
    private void openPojav() {
        Intent launch = getPackageManager().getLaunchIntentForPackage(POJAV_PACKAGE);
        if (launch != null) {
            launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            try {
                startActivity(launch);
                toast("PojavLauncher açıldı · sunucu: " + SERVER + ":" + SERVER_PORT);
                return;
            } catch (ActivityNotFoundException ignored) {
                // aşağıdaki indirme akışına düşer
            }
        }
        toast("PojavLauncher kurulu değil — indirme sayfası açılıyor");
        try {
            startActivity(new Intent(Intent.ACTION_VIEW,
                    Uri.parse("https://github.com/PojavLauncherTeam/PojavLauncher/releases/latest")));
        } catch (ActivityNotFoundException ignored) {
            toast("Tarayıcı bulunamadı");
        }
    }

    private void toast(String message) {
        runOnUiThread(() -> Toast.makeText(this, message, Toast.LENGTH_SHORT).show());
    }

    @Override
    public void onBackPressed() {
        if (web != null && web.canGoBack()) {
            web.goBack();
        } else {
            super.onBackPressed();
        }
    }

    @Override
    protected void onDestroy() {
        if (web != null) {
            web.loadUrl("about:blank");
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }

    /** JS köprüsü: arayüzden "Pojav ile oyna" çağrısı. */
    public class Bridge {
        @JavascriptInterface
        public void openPojav() {
            MainActivity.this.openPojav();
        }

        @JavascriptInterface
        public String serverAddress() {
            return SERVER + ":" + SERVER_PORT;
        }
    }
}
