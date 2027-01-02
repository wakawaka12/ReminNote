package com.wakawaka12.reminnote.mobile;

import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.util.Base64;
import android.view.View;
import android.webkit.WebView;

import androidx.core.content.IntentCompat;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;

import com.getcapacitor.BridgeActivity;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;

public class MainActivity extends BridgeActivity {
    private static final int MAX_SHARE_IMAGE_BYTES = 10 * 1024 * 1024;
    private int lastTopInsetPx = 0;
    private int lastBottomInsetPx = 0;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(ReminNoteNativePlugin.class);
        super.onCreate(savedInstanceState);

        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        ReminNoteAlarmScheduler.ensureChannels(this);
        ReminNoteRescheduleWorker.ensureScheduled(this);

        View rootView = findViewById(android.R.id.content);
        if (rootView != null) {
            ViewCompat.setOnApplyWindowInsetsListener(rootView, (v, insets) -> {
                Insets bars = insets.getInsets(
                        WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout()
                );
                float density = getResources().getDisplayMetrics().density;
                if (density <= 0f) density = 1f;
                lastTopInsetPx = Math.round(bars.top / density);
                lastBottomInsetPx = Math.round(bars.bottom / density);
                applyInsetsToWebView();
                return insets;
            });
        }

        handleIncomingIntent(getIntent());
    }

    @Override
    public void onResume() {
        super.onResume();
        View rootView = findViewById(android.R.id.content);
        if (rootView != null) {
            ViewCompat.requestApplyInsets(rootView);
        }
        applyInsetsToWebView();
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleIncomingIntent(intent);
    }

    private void applyInsetsToWebView() {
        if (this.bridge == null) return;
        WebView wv = this.bridge.getWebView();
        if (wv == null) return;
        final String js = "document.documentElement.style.setProperty('--rn-inset-top','" + lastTopInsetPx + "px');"
                + "document.documentElement.style.setProperty('--rn-inset-bottom','" + lastBottomInsetPx + "px');";
        wv.post(() -> wv.evaluateJavascript(js, null));
    }

    private void handleIncomingIntent(Intent intent) {
        if (intent == null) return;
        boolean triggered = false;

        if (intent.getBooleanExtra(ReminNoteWidgetProvider.EXTRA_OPEN_CAPTURE, false)) {
            ReminNoteStore.openCaptureFlag = true;
            intent.removeExtra(ReminNoteWidgetProvider.EXTRA_OPEN_CAPTURE);
            triggered = true;
        }

        String openTab = intent.getStringExtra(ReminNoteActionReceiver.EXTRA_OPEN_TAB);
        if (openTab != null && !openTab.isEmpty()) {
            ReminNoteStore.pendingOpenTab = openTab;
            intent.removeExtra(ReminNoteActionReceiver.EXTRA_OPEN_TAB);
            triggered = true;
        }

        String action = intent.getAction();
        String type = intent.getType();
        if (Intent.ACTION_SEND.equals(action) && type != null) {
            try {
                JSONObject share = new JSONObject();
                String text = intent.getStringExtra(Intent.EXTRA_TEXT);
                String subject = intent.getStringExtra(Intent.EXTRA_SUBJECT);
                if (text != null) share.put("text", text.length() > 10000 ? text.substring(0, 10000) : text);
                if (subject != null) share.put("subject", subject.length() > 500 ? subject.substring(0, 500) : subject);

                if (type.startsWith("image/")) {
                    Uri streamUri = IntentCompat.getParcelableExtra(intent, Intent.EXTRA_STREAM, Uri.class);
                    if (streamUri != null) {
                        byte[] bytes = readUriBytesLimited(streamUri, MAX_SHARE_IMAGE_BYTES);
                        if (bytes != null && bytes.length > 0 && isValidImageMagic(bytes)) {
                            share.put("imageBase64", Base64.encodeToString(bytes, Base64.NO_WRAP));
                            share.put("imageMime", type);
                            share.put("fileName", "shared_" + System.currentTimeMillis() + ".jpg");
                        }
                    }
                }
                if (share.length() > 0) {
                    ReminNoteStore.pendingShare = share;
                    triggered = true;
                }
            } catch (Exception ignored) {
            }
            intent.setAction(null);
        }

        if (triggered && this.bridge != null) {
            this.bridge.triggerWindowJSEvent("rn:native-intent");
        }
    }

    private static boolean isValidImageMagic(byte[] buf) {
        if (buf.length >= 8 && (buf[0] & 0xFF) == 0x89 && buf[1] == 0x50 && buf[2] == 0x4E && buf[3] == 0x47) {
            return true;
        }
        if (buf.length >= 3 && (buf[0] & 0xFF) == 0xFF && (buf[1] & 0xFF) == 0xD8 && (buf[2] & 0xFF) == 0xFF) {
            return true;
        }
        if (buf.length >= 12 && buf[0] == 'R' && buf[1] == 'I' && buf[2] == 'F' && buf[3] == 'F'
                && buf[8] == 'W' && buf[9] == 'E' && buf[10] == 'B' && buf[11] == 'P') {
            return true;
        }
        return buf.length >= 6 && buf[0] == 'G' && buf[1] == 'I' && buf[2] == 'F' && buf[3] == '8';
    }

    private byte[] readUriBytesLimited(Uri uri, int maxBytes) {
        try (InputStream is = getContentResolver().openInputStream(uri)) {
            if (is == null) return null;
            ByteArrayOutputStream bos = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int total = 0;
            int n;
            while ((n = is.read(buf)) != -1) {
                total += n;
                if (total > maxBytes) return null;
                bos.write(buf, 0, n);
            }
            return bos.toByteArray();
        } catch (Exception e) {
            return null;
        }
    }
}
