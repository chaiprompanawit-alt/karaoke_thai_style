package app.karaoke.tv;

import android.app.Activity;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.graphics.Color;
import android.os.Bundle;
import android.util.Log;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.WindowManager;
import android.webkit.ConsoleMessage;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.TextView;

import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;

import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.Collections;
import java.util.Locale;

/** หน้าต่างเดียวเต็มจอ: เปิดเซิร์ฟเวอร์ในเครื่อง แล้วให้ WebView เล่นหน้าคาราโอเกะ รีโมททีวีแปลงเป็นคำสั่งของหน้าเว็บ */
public class MainActivity extends Activity {
    private static final String TAG = "karaoke";
    private static final int PORT = 8787;
    private static final int WEBVIEW_MIN = 89; // หน้าเว็บใช้ top-level await (89) และ aspect-ratio (88)

    private KaraokeServer server;
    private WebView web;
    private String home;

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON
            | WindowManager.LayoutParams.FLAG_ALT_FOCUSABLE_IM); // แป้นพิมพ์บนจอต้องไม่เด้งทับเพลง คีย์บอร์ดจริงยังพิมพ์ได้
        try {
            server = new KaraokeServer(PORT, pin(), new File(getFilesDir(), "saved.json"), name -> getAssets().open("www/" + name));
        } catch (IOException e) {
            Log.e(TAG, "เปิดเซิร์ฟเวอร์ไม่ได้", e);
            fail("เปิดโปรแกรมไม่สำเร็จ ลองปิดแล้วเปิดทีวีใหม่");
            return;
        }
        home = "http://localhost:" + server.port() + "/";
        if (webViewVersion() < WEBVIEW_MIN) {
            fail("Android System WebView ในทีวีเก่าเกินไป\nอัปเดตจาก Play Store แล้วเปิดคาราโอเกะใหม่");
            return;
        }
        openWeb();
    }

    /** อ่านไม่ออกก็ปล่อยให้ลองเปิด ดีกว่าห้ามเครื่องที่ใช้ได้ */
    private int webViewVersion() {
        PackageInfo p = WebViewCompat.getCurrentWebViewPackage(this);
        try { return Integer.parseInt(p.versionName.split("\\.")[0]); } catch (RuntimeException e) { return Integer.MAX_VALUE; }
    }

    /** รหัสในคิวอาร์ ใช้รหัสเดิมตลอด มือถือที่เคยสแกนแล้วเปิดหน้าเดิมต่อได้ */
    private String pin() {
        SharedPreferences prefs = getSharedPreferences("karaoke", MODE_PRIVATE);
        String pin = prefs.getString("pin", null);
        if (pin == null) {
            pin = String.format(Locale.ROOT, "%04d", new SecureRandom().nextInt(10000));
            prefs.edit().putString("pin", pin).apply();
        }
        return pin;
    }

    private void openWeb() {
        try {
            web = new WebView(this);
        } catch (RuntimeException e) { // ทีวีบางรุ่นปิดหรือไม่มี Android System WebView
            Log.e(TAG, "ไม่มี WebView", e);
            fail("ทีวีเครื่องนี้ไม่มี Android System WebView\nติดตั้งหรือเปิดใช้จาก Play Store แล้วเปิดคาราโอเกะใหม่");
            return;
        }
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true); // YouTube ต้องใช้
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setUseWideViewPort(true);
        s.setLoadWithOverviewMode(true);
        s.setTextZoom(100);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setSupportMultipleWindows(false);
        if (BuildConfig.DEBUG) WebView.setWebContentsDebuggingEnabled(true);
        web.setBackgroundColor(Color.BLACK);
        web.setVerticalScrollBarEnabled(false);
        web.setHorizontalScrollBarEnabled(false);
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onConsoleMessage(ConsoleMessage m) {
                if (BuildConfig.DEBUG) Log.d(TAG, m.message() + " @" + m.sourceId() + ":" + m.lineNumber());
                return true;
            }
        });
        web.setWebViewClient(new WebViewClient() {
            // ลิงก์ไปหน้าอื่น (เช่น โลโก้ YouTube) ต้องไม่พาออกจากโปรแกรม
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                return r.isForMainFrame() && !r.getUrl().toString().startsWith(home);
            }
            @Override public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) {
                if (r.isForMainFrame()) v.postDelayed(() -> { if (v == web) v.loadUrl(home); }, 1000);
            }
            // ทีวีแรมน้อยอาจฆ่าตัวเล่น เปิดใหม่ให้เอง คิวยังอยู่
            @Override public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) {
                Log.w(TAG, "WebView หยุดทำงาน เปิดใหม่");
                v.destroy();
                web = null;
                openWeb();
                return true;
            }
        });
        addKeyShift();
        setContentView(web);
        web.loadUrl(home);
        web.requestFocus();
    }

    /** ปรับคีย์ต้องทำข้างในกรอบเครื่องเล่น WebView รุ่นเก่าทำไม่ได้ มือถือจะไม่ขึ้นปุ่มคีย์ */
    private void addKeyShift() {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) return;
        try {
            String pitch = asset("www/key-worklet.js").replace("export class", "class");
            WebViewCompat.addDocumentStartJavaScript(web, asset("key-frame.js").replace("/*PITCH*/", pitch),
                Collections.singleton("https://www.youtube.com"));
        } catch (IOException e) {
            Log.w(TAG, "ใส่ตัวปรับคีย์ไม่ได้", e);
        }
    }

    private String asset(String name) throws IOException {
        try (InputStream in = getAssets().open(name)) { return new String(KaraokeServer.all(in), StandardCharsets.UTF_8); }
    }

    private void fail(String text) {
        TextView t = new TextView(this);
        t.setText(text);
        t.setTextSize(24);
        t.setTextColor(Color.WHITE);
        t.setGravity(Gravity.CENTER);
        setContentView(t);
    }

    @Override
    public void onWindowFocusChanged(boolean focused) {
        super.onWindowFocusChanged(focused);
        if (focused) getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
            | View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
            | View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
    }

    // ---------- รีโมททีวี ----------
    private static String command(int key) {
        switch (key) {
            case KeyEvent.KEYCODE_DPAD_CENTER: case KeyEvent.KEYCODE_ENTER: case KeyEvent.KEYCODE_NUMPAD_ENTER: case KeyEvent.KEYCODE_BUTTON_A: return "ok";
            case KeyEvent.KEYCODE_DPAD_UP: return "up";
            case KeyEvent.KEYCODE_DPAD_DOWN: return "down";
            case KeyEvent.KEYCODE_DPAD_LEFT: return "left";
            case KeyEvent.KEYCODE_DPAD_RIGHT: return "right";
            case KeyEvent.KEYCODE_BACK: case KeyEvent.KEYCODE_BUTTON_B: return "back";
            case KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE: case KeyEvent.KEYCODE_HEADSETHOOK: return "toggle";
            case KeyEvent.KEYCODE_MEDIA_PLAY: return "play";
            case KeyEvent.KEYCODE_MEDIA_PAUSE: return "pause";
            case KeyEvent.KEYCODE_MEDIA_STOP: return "stop";
            case KeyEvent.KEYCODE_MEDIA_NEXT: case KeyEvent.KEYCODE_MEDIA_FAST_FORWARD: case KeyEvent.KEYCODE_CHANNEL_UP: return "next";
            case KeyEvent.KEYCODE_MEDIA_PREVIOUS: case KeyEvent.KEYCODE_MEDIA_REWIND: case KeyEvent.KEYCODE_CHANNEL_DOWN: return "restart";
            default: return null;
        }
    }

    // จับที่นี่ก่อนถึง WebView เพราะบางทีโฟกัสอยู่ในเครื่องเล่น YouTube แล้วหน้าเว็บจะไม่ได้ปุ่ม
    @Override
    public boolean dispatchKeyEvent(KeyEvent e) {
        String name = command(e.getKeyCode());
        if (name == null) return super.dispatchKeyEvent(e);
        if (e.getAction() != KeyEvent.ACTION_DOWN) return true;
        boolean repeatable = name.equals("up") || name.equals("down");
        if (e.getRepeatCount() > 0 && !repeatable) return true;
        if (web == null) { if (name.equals("back")) finish(); return true; }
        web.evaluateJavascript("window.karaokeTv ? karaokeTv.key('" + name + "') : 'none'", result -> {
            if (name.equals("back") && !"\"done\"".equals(result)) finish();
        });
        return true;
    }

    // ---------- วงจรชีวิต ----------
    @Override
    protected void onStop() {
        super.onStop();
        if (web == null) return;
        // กดปุ่ม Home ของทีวีแล้วเพลงต้องหยุด
        web.evaluateJavascript("window.karaokeTv && karaokeTv.key('pause')", null);
        web.postDelayed(() -> { if (web != null && !started) web.onPause(); }, 500);
    }

    private boolean started;
    @Override
    protected void onStart() {
        super.onStart();
        started = true;
        if (web != null) web.onResume();
    }

    @Override
    protected void onPause() {
        super.onPause();
        started = false;
    }

    @Override
    protected void onResume() {
        super.onResume();
        started = true;
    }

    @Override
    protected void onDestroy() {
        if (web != null) { web.destroy(); web = null; }
        if (server != null) server.stop();
        super.onDestroy();
    }
}
