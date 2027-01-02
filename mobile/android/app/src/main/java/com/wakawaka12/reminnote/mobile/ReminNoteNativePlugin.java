package com.wakawaka12.reminnote.mobile;

import android.Manifest;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;
import android.util.Base64;
import android.widget.Toast;

import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.InetAddress;
import java.net.UnknownHostException;
import java.util.ArrayList;
import java.util.Iterator;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import okhttp3.Dns;
import okhttp3.MediaType;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.RequestBody;
import okhttp3.Response;
import okhttp3.ResponseBody;

@CapacitorPlugin(
        name = "ReminNoteNative",
        permissions = {
                @Permission(
                        alias = "notifications",
                        strings = {Manifest.permission.POST_NOTIFICATIONS}
                )
        }
)
public class ReminNoteNativePlugin extends Plugin {
    private static final String KAZUMI_PKG = "com.predidit.kazumi";
    private static final int MAX_HTTP_BODY_BYTES = 16 * 1024 * 1024;
    private static final ExecutorService HTTP_EXECUTOR = Executors.newFixedThreadPool(4);
    private static final Dns SAFE_DNS = hostname -> {
        List<InetAddress> addrs = Dns.SYSTEM.lookup(hostname);
        for (InetAddress addr : addrs) {
            if (isBlockedInetAddress(addr)) {
                throw new UnknownHostException("Blocked address");
            }
        }
        return addrs;
    };
    private static final OkHttpClient SHARED_HTTP_CLIENT = new OkHttpClient.Builder()
            .dns(SAFE_DNS)
            .connectTimeout(15, TimeUnit.SECONDS)
            .readTimeout(20, TimeUnit.SECONDS)
            .writeTimeout(20, TimeUnit.SECONDS)
            .build();
    private static final OkHttpClient QUICK_ACTION_HTTP_CLIENT = SHARED_HTTP_CLIENT.newBuilder()
            .callTimeout(6, TimeUnit.SECONDS)
            .connectTimeout(4, TimeUnit.SECONDS)
            .readTimeout(5, TimeUnit.SECONDS)
            .writeTimeout(5, TimeUnit.SECONDS)
            .build();

    static OkHttpClient getSharedHttpClient() {
        return SHARED_HTTP_CLIENT;
    }

    static OkHttpClient getQuickActionHttpClient() {
        return QUICK_ACTION_HTTP_CLIENT;
    }

    static ExecutorService getBackgroundExecutor() {
        return HTTP_EXECUTOR;
    }

    @PluginMethod
    public void syncNativeState(PluginCall call) {
        Context ctx = getContext();
        String alarmsJson = call.getString("alarmsJson", "[]");
        String widgetJson = call.getString("widgetJson", "{}");
        String syncConfigJson = call.getString("syncConfigJson", "{}");

        ReminNoteStore.saveAlarmsJson(ctx, alarmsJson);
        ReminNoteStore.saveWidgetJson(ctx, widgetJson);
        ReminNoteStore.saveSyncConfigJson(ctx, syncConfigJson);

        ReminNoteAlarmScheduler.rescheduleAll(ctx, alarmsJson);
        ReminNoteWidgetProvider.refreshAll(ctx);

        JSObject ret = new JSObject();
        ret.put("ok", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void drainPendingNativeActions(PluginCall call) {
        String actionsJson = ReminNoteStore.drainPendingActionsJson(getContext());
        JSObject ret = new JSObject();
        ret.put("actionsJson", actionsJson);
        call.resolve(ret);
    }

    @PluginMethod
    public void peekPendingNativeActions(PluginCall call) {
        String actionsJson = ReminNoteStore.peekPendingActionsJson(getContext());
        JSObject ret = new JSObject();
        ret.put("actionsJson", actionsJson);
        call.resolve(ret);
    }

    @PluginMethod
    public void ackPendingNativeActions(PluginCall call) {
        int count = Math.max(0, call.getInt("count", 0));
        ReminNoteStore.ackPendingActions(getContext(), count);
        JSObject ret = new JSObject();
        ret.put("ok", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void consumePendingShare(PluginCall call) {
        JSONObject share = ReminNoteStore.pendingShare;
        ReminNoteStore.pendingShare = null;
        JSObject ret = new JSObject();
        if (share == null) {
            ret.put("hasShare", false);
        } else {
            ret.put("hasShare", true);
            ret.put("text", share.optString("text", ""));
            ret.put("subject", share.optString("subject", ""));
            if (share.has("imageBase64")) {
                ret.put("imageBase64", share.optString("imageBase64"));
                ret.put("imageMime", share.optString("imageMime", "image/jpeg"));
                ret.put("fileName", share.optString("fileName", "shared.jpg"));
            }
        }
        call.resolve(ret);
    }

    @PluginMethod
    public void consumeOpenCaptureFlag(PluginCall call) {
        boolean flag = ReminNoteStore.openCaptureFlag;
        ReminNoteStore.openCaptureFlag = false;
        JSObject ret = new JSObject();
        ret.put("openCapture", flag);
        call.resolve(ret);
    }

    @PluginMethod
    public void consumeOpenTab(PluginCall call) {
        String tab = ReminNoteStore.pendingOpenTab;
        ReminNoteStore.pendingOpenTab = null;
        JSObject ret = new JSObject();
        ret.put("tab", tab == null ? "" : tab);
        call.resolve(ret);
    }

    @PluginMethod
    public void saveSecret(PluginCall call) {
        String key = call.getString("key", "");
        String value = call.getString("value", "");
        if (key == null || key.isEmpty()) {
            call.reject("Missing key");
            return;
        }
        boolean ok = ReminNoteStore.saveSecret(getContext(), key, value);
        JSObject ret = new JSObject();
        ret.put("ok", ok);
        call.resolve(ret);
    }

    @PluginMethod
    public void getSecrets(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("secretsJson", ReminNoteStore.getSecretsJson(getContext()).toString());
        call.resolve(ret);
    }

    @PluginMethod
    public void getPermissionHealth(PluginCall call) {
        Context ctx = getContext();
        boolean notifGranted = NotificationManagerCompat.from(ctx).areNotificationsEnabled();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            notifGranted = notifGranted && ContextCompat.checkSelfPermission(
                    ctx, Manifest.permission.POST_NOTIFICATIONS
            ) == PackageManager.PERMISSION_GRANTED;
        }
        boolean exactGranted = ReminNoteAlarmScheduler.canScheduleExact(ctx);
        boolean batteryIgnored = true;
        PowerManager pm = (PowerManager) ctx.getSystemService(Context.POWER_SERVICE);
        if (pm != null) {
            batteryIgnored = pm.isIgnoringBatteryOptimizations(ctx.getPackageName());
        }

        JSObject ret = new JSObject();
        ret.put("notificationsGranted", notifGranted);
        ret.put("exactAlarmGranted", exactGranted);
        ret.put("batteryOptimizationIgnored", batteryIgnored);
        ret.put("sdkInt", Build.VERSION.SDK_INT);
        ret.put("androidRelease", Build.VERSION.RELEASE);
        ret.put("manufacturer", Build.MANUFACTURER);
        ret.put("model", Build.MODEL);
        call.resolve(ret);
    }

    @PluginMethod
    public void requestNotificationPermission(PluginCall call) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
            JSObject ret = new JSObject();
            ret.put("granted", NotificationManagerCompat.from(getContext()).areNotificationsEnabled());
            call.resolve(ret);
            return;
        }
        if (getPermissionState("notifications") == PermissionState.GRANTED) {
            JSObject ret = new JSObject();
            ret.put("granted", true);
            call.resolve(ret);
            return;
        }
        requestPermissionForAlias("notifications", call, "notificationPermissionCallback");
    }

    @PermissionCallback
    private void notificationPermissionCallback(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("granted", getPermissionState("notifications") == PermissionState.GRANTED);
        call.resolve(ret);
    }

    @PluginMethod
    public void openPermissionSettings(PluginCall call) {
        Context ctx = getContext();
        String target = call.getString("target", "notifications");
        boolean opened = false;
        try {
            Intent intent = null;
            if ("notifications".equals(target)) {
                intent = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                        .putExtra(Settings.EXTRA_APP_PACKAGE, ctx.getPackageName());
            } else if ("exact_alarm".equals(target)) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    intent = new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM)
                            .setData(Uri.parse("package:" + ctx.getPackageName()));
                } else {
                    intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS)
                            .setData(Uri.parse("package:" + ctx.getPackageName()));
                }
            } else if ("battery".equals(target)) {
                Intent direct = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS)
                        .setData(Uri.parse("package:" + ctx.getPackageName()));
                if (direct.resolveActivity(ctx.getPackageManager()) != null) {
                    intent = direct;
                } else {
                    intent = new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
                }
            } else if ("autostart".equals(target)) {
                intent = resolveAutostartIntent(ctx);
            }
            if (intent != null && intent.resolveActivity(ctx.getPackageManager()) != null) {
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(intent);
                opened = true;
            } else {
                Intent fallback = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS)
                        .setData(Uri.parse("package:" + ctx.getPackageName()))
                        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(fallback);
                opened = true;
            }
        } catch (Exception ignored) {
            // Fallback 到应用详情页
            try {
                Intent fallback = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS)
                        .setData(Uri.parse("package:" + ctx.getPackageName()))
                        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(fallback);
                opened = true;
            } catch (Exception ignored2) {
            }
        }
        JSObject ret = new JSObject();
        ret.put("opened", opened);
        call.resolve(ret);
    }

    private Intent resolveAutostartIntent(Context ctx) {
        String brand = ((Build.MANUFACTURER == null ? "" : Build.MANUFACTURER) + " " +
                (Build.BRAND == null ? "" : Build.BRAND)).toLowerCase(Locale.ROOT);
        List<String[]> candidates = new ArrayList<>();
        String[][] xiaomi = {
                {"com.miui.securitycenter", "com.miui.permcenter.autostart.AutoStartManagementActivity"}
        };
        String[][] huaweiHonor = {
                {"com.huawei.systemmanager", "com.huawei.systemmanager.startupmgr.ui.StartupNormalAppListActivity"},
                {"com.huawei.systemmanager", "com.huawei.systemmanager.optimize.process.ProtectActivity"},
                {"com.hihonor.systemmanager", "com.hihonor.systemmanager.startupmgr.ui.StartupNormalAppListActivity"}
        };
        String[][] oppoGroup = {
                {"com.coloros.safecenter", "com.coloros.safecenter.permission.startup.StartupAppListActivity"},
                {"com.oplus.safecenter", "com.oplus.safecenter.permission.startup.StartupAppListActivity"},
                {"com.oppo.safe", "com.oppo.safe.permission.startup.StartupAppListActivity"}
        };
        String[][] vivoGroup = {
                {"com.iqoo.secure", "com.iqoo.secure.ui.phoneoptimize.AddWhiteListActivity"},
                {"com.vivo.permissionmanager", "com.vivo.permissionmanager.activity.BgStartUpManagerActivity"}
        };
        String[][] samsung = {
                {"com.samsung.android.lool", "com.samsung.android.sm.battery.ui.BatteryActivity"},
                {"com.samsung.android.sm", "com.samsung.android.sm.ui.battery.BatteryActivity"}
        };
        String[][] meizu = {
                {"com.meizu.safe", "com.meizu.safe.security.SHOW_APPSEC"}
        };

        if (brand.contains("xiaomi") || brand.contains("redmi") || brand.contains("poco")) {
            addAll(candidates, xiaomi);
        } else if (brand.contains("huawei") || brand.contains("honor")) {
            addAll(candidates, huaweiHonor);
        } else if (brand.contains("oppo") || brand.contains("oneplus") || brand.contains("realme")) {
            addAll(candidates, oppoGroup);
        } else if (brand.contains("vivo") || brand.contains("iqoo")) {
            addAll(candidates, vivoGroup);
        } else if (brand.contains("samsung")) {
            addAll(candidates, samsung);
        } else if (brand.contains("meizu")) {
            addAll(candidates, meizu);
        }
        addAll(candidates, xiaomi);
        addAll(candidates, huaweiHonor);
        addAll(candidates, oppoGroup);
        addAll(candidates, vivoGroup);
        addAll(candidates, samsung);
        addAll(candidates, meizu);

        PackageManager pm = ctx.getPackageManager();
        for (String[] pair : candidates) {
            Intent intent = new Intent();
            intent.setComponent(new ComponentName(pair[0], pair[1]));
            if ("com.meizu.safe".equals(pair[0])) {
                intent.putExtra("packageName", ctx.getPackageName());
            }
            if (intent.resolveActivity(pm) != null) {
                return intent;
            }
        }
        return null;
    }

    private static void addAll(List<String[]> target, String[][] items) {
        for (String[] item : items) target.add(item);
    }

    @PluginMethod
    public void fireTestNotification(PluginCall call) {
        Context ctx = getContext();
        ReminNoteAlarmScheduler.ensureChannels(ctx);
        ReminNoteAlarmReceiver.showNotification(
                ctx,
                99001,
                "ReminNote 测试提醒",
                "点击下方按钮可不打开 App 静默打卡或稍后提醒",
                "timed",
                false,
                "__test_noop__",
                "",
                true,
                true,
                false
        );
        JSObject ret = new JSObject();
        ret.put("ok", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void openKazumi(PluginCall call) {
        Context ctx = getContext();
        String deepLink = call.getString("deepLink", null);
        String title = call.getString("title", "");
        boolean launched = false;
        boolean fallbackCopied = false;

        // 1. 优先尝试通过深层链接直达 Kazumi 详情页
        if (deepLink != null && !deepLink.trim().isEmpty()) {
            try {
                Intent viewIntent = new Intent(Intent.ACTION_VIEW, Uri.parse(deepLink.trim()));
                viewIntent.setPackage(KAZUMI_PKG);
                viewIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                if (viewIntent.resolveActivity(ctx.getPackageManager()) != null) {
                    ctx.startActivity(viewIntent);
                    launched = true;
                }
            } catch (Exception ignored) {
            }
        }

        // 2. 回退直接拉起 Kazumi 主界面并自动复制番名方便搜索
        if (!launched) {
            try {
                Intent launchIntent = ctx.getPackageManager().getLaunchIntentForPackage(KAZUMI_PKG);
                if (launchIntent != null) {
                    if (title != null && !title.trim().isEmpty()) {
                        ClipboardManager cm = (ClipboardManager) ctx.getSystemService(Context.CLIPBOARD_SERVICE);
                        if (cm != null) {
                            cm.setPrimaryClip(ClipData.newPlainText("ReminNote", title.trim()));
                            fallbackCopied = true;
                        }
                    }
                    launchIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    ctx.startActivity(launchIntent);
                    launched = true;
                }
            } catch (Exception ignored) {
            }
        }

        JSObject ret = new JSObject();
        ret.put("launched", launched);
        ret.put("fallbackCopied", fallbackCopied);
        call.resolve(ret);
    }

    @PluginMethod
    public void copyText(PluginCall call) {
        String text = call.getString("text", "");
        ClipboardManager cm = (ClipboardManager) getContext().getSystemService(Context.CLIPBOARD_SERVICE);
        if (cm != null && !text.isEmpty()) {
            cm.setPrimaryClip(ClipData.newPlainText("ReminNote", text));
            android.app.Activity act = getActivity();
            if (act != null) {
                act.runOnUiThread(() ->
                        Toast.makeText(getContext(), "已复制", Toast.LENGTH_SHORT).show()
                );
            }
        }
        JSObject ret = new JSObject();
        ret.put("ok", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void httpRequest(PluginCall call) {
        String url = call.getString("url", "");
        String method = call.getString("method", "GET").toUpperCase();
        JSObject headersObj = call.getObject("headers", new JSObject());
        String bodyText = call.getString("bodyText", null);
        String bodyBase64 = call.getString("bodyBase64", null);
        String responseType = call.getString("responseType", "text");
        int timeoutMs = Math.max(3000, Math.min(60000, call.getInt("timeoutMs", 20000)));

        if (url == null || url.isEmpty() || (!url.startsWith("https://") && !url.startsWith("http://"))) {
            call.reject("Invalid URL");
            return;
        }
        try {
            String host = Uri.parse(url).getHost();
            if (host == null || isBlockedMetadataHost(host)) {
                call.reject("Blocked host");
                return;
            }
        } catch (Exception e) {
            call.reject("Invalid URL");
            return;
        }

        HTTP_EXECUTOR.execute(() -> {
            try {
                OkHttpClient client = SHARED_HTTP_CLIENT.newBuilder()
                        .connectTimeout(timeoutMs, TimeUnit.MILLISECONDS)
                        .readTimeout(timeoutMs, TimeUnit.MILLISECONDS)
                        .writeTimeout(timeoutMs, TimeUnit.MILLISECONDS)
                        .build();

                Request.Builder builder = new Request.Builder().url(url);
                String contentType = "application/octet-stream";
                if (headersObj != null) {
                    Iterator<String> keys = headersObj.keys();
                    while (keys.hasNext()) {
                        String k = keys.next();
                        String v = headersObj.getString(k, "");
                        if ("content-type".equalsIgnoreCase(k) && !v.isEmpty()) {
                            contentType = v;
                        }
                        if (!v.isEmpty()) {
                            builder.header(k, v);
                        }
                    }
                }

                RequestBody body = null;
                if (bodyText != null) {
                    body = RequestBody.create(bodyText, MediaType.parse(contentType));
                } else if (bodyBase64 != null) {
                    byte[] bytes = Base64.decode(bodyBase64, Base64.DEFAULT);
                    body = RequestBody.create(bytes, MediaType.parse(contentType));
                } else if ("PUT".equals(method) || "POST".equals(method)) {
                    body = RequestBody.create(new byte[0], MediaType.parse(contentType));
                }

                builder.method(method, body);
                try (Response resp = client.newCall(builder.build()).execute()) {
                    JSObject ret = new JSObject();
                    ret.put("status", resp.code());
                    ret.put("ok", resp.isSuccessful());
                    ret.put("contentType", resp.header("Content-Type", ""));
                    String etag = resp.header("ETag", "");
                    if (etag != null && !etag.isEmpty()) {
                        ret.put("etag", etag);
                    }
                    ResponseBody respBody = resp.body();
                    if (respBody != null) {
                        if (respBody.contentLength() > MAX_HTTP_BODY_BYTES) {
                            call.reject("Response too large");
                            return;
                        }
                        byte[] data;
                        try (InputStream is = respBody.byteStream();
                             ByteArrayOutputStream out = new ByteArrayOutputStream()) {
                            byte[] buf = new byte[8192];
                            int total = 0;
                            int read;
                            while ((read = is.read(buf)) != -1) {
                                total += read;
                                if (total > MAX_HTTP_BODY_BYTES) {
                                    call.reject("Response too large");
                                    return;
                                }
                                out.write(buf, 0, read);
                            }
                            data = out.toByteArray();
                        }
                        if ("base64".equals(responseType)) {
                            ret.put("bodyBase64", Base64.encodeToString(data, Base64.NO_WRAP));
                        } else {
                            ret.put("text", new String(data, java.nio.charset.StandardCharsets.UTF_8));
                        }
                    }
                    call.resolve(ret);
                }
            } catch (Exception e) {
                call.reject(e.getMessage() == null ? "Network error" : e.getMessage());
            }
        });
    }

    private static boolean isBlockedMetadataHost(String rawHost) {
        if (rawHost == null) return true;
        String h = rawHost.trim().toLowerCase(Locale.ROOT);
        if (h.startsWith("[") && h.endsWith("]")) {
            h = h.substring(1, h.length() - 1);
        }
        if (h.isEmpty() || "0.0.0.0".equals(h) || "::".equals(h)) return true;
        if (h.startsWith("169.254.") || h.startsWith("::ffff:169.254.")) return true;
        // 仅对 IPv6 字面量拦截 fe80::/10 与 fc00::/7，避免误杀 fd 开头的正常域名
        if (h.contains(":")) {
            return h.startsWith("fe80:") || h.startsWith("fc") || h.startsWith("fd");
        }
        return false;
    }

    private static boolean isBlockedInetAddress(InetAddress addr) {
        if (addr == null) return true;
        if (addr.isLinkLocalAddress() || addr.isAnyLocalAddress() || addr.isMulticastAddress()) {
            return true;
        }
        byte[] bytes = addr.getAddress();
        if (bytes.length == 4) {
            int b0 = bytes[0] & 0xFF;
            int b1 = bytes[1] & 0xFF;
            return b0 == 169 && b1 == 254;
        }
        if (bytes.length == 16) {
            // IPv4-mapped IPv6 (::ffff:169.254.x.x)
            boolean v4Mapped = true;
            for (int i = 0; i < 10; i++) {
                if (bytes[i] != 0) {
                    v4Mapped = false;
                    break;
                }
            }
            if (v4Mapped && (bytes[10] & 0xFF) == 0xFF && (bytes[11] & 0xFF) == 0xFF) {
                return (bytes[12] & 0xFF) == 169 && (bytes[13] & 0xFF) == 254;
            }
            // IPv6 ULA fc00::/7
            return (bytes[0] & 0xFE) == 0xFC;
        }
        return false;
    }
}
