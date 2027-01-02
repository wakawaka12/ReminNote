package com.wakawaka12.reminnote.mobile;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Handler;
import android.os.Looper;
import android.widget.Toast;

import androidx.core.app.NotificationManagerCompat;

import org.json.JSONObject;

import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;

public class ReminNoteActionReceiver extends BroadcastReceiver {
    public static final String ACTION_COMPLETE_TASK = BuildConfig.APPLICATION_ID + ".ACTION_COMPLETE_TASK";
    public static final String ACTION_SNOOZE_TASK = BuildConfig.APPLICATION_ID + ".ACTION_SNOOZE_TASK";
    public static final String ACTION_MUTE_ALLDAY = BuildConfig.APPLICATION_ID + ".ACTION_MUTE_ALLDAY";
    public static final String EXTRA_OPEN_TAB = "open_tab";

    @Override
    public void onReceive(Context context, Intent intent) {
        String action = intent.getAction();
        if (action == null) return;

        int notifId = intent.getIntExtra(ReminNoteAlarmScheduler.EXTRA_ALARM_ID, -1);
        if (notifId >= 0) {
            NotificationManagerCompat.from(context).cancel(notifId);
        }

        if (ACTION_SNOOZE_TASK.equals(action)) {
            String title = intent.getStringExtra(ReminNoteAlarmScheduler.EXTRA_TITLE);
            String body = intent.getStringExtra(ReminNoteAlarmScheduler.EXTRA_BODY);
            String taskId = intent.getStringExtra(ReminNoteAlarmScheduler.EXTRA_TASK_ID);
            String channel = intent.getStringExtra(ReminNoteAlarmScheduler.EXTRA_CHANNEL);
            boolean urgent = intent.getBooleanExtra(ReminNoteAlarmScheduler.EXTRA_URGENT, false);
            ReminNoteAlarmScheduler.scheduleSnooze(
                    context,
                    Math.max(100, notifId),
                    title == null ? "ReminNote 提醒" : title,
                    body == null ? "" : body,
                    taskId,
                    channel,
                    urgent,
                    15L * 60L * 1000L
            );
            showToast(context, "将在 15 分钟后再次提醒");
            return;
        }

        if (ACTION_COMPLETE_TASK.equals(action)) {
            String openTab = intent.getStringExtra(EXTRA_OPEN_TAB);
            if (openTab != null && !openTab.isEmpty()) {
                Intent openIntent = new Intent(context, MainActivity.class);
                openIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
                openIntent.putExtra(EXTRA_OPEN_TAB, openTab);
                context.startActivity(openIntent);
                return;
            }
            String taskId = intent.getStringExtra(ReminNoteAlarmScheduler.EXTRA_TASK_ID);
            if (taskId == null || taskId.isEmpty()) return;

            ReminNoteAlarmScheduler.cancelTaskAlarms(context, taskId);
            ReminNoteStore.removeTaskFromWidgetSnapshot(context, taskId);
            ReminNoteWidgetProvider.refreshAll(context);
            showToast(context, "已标记完成");

            try {
                JSONObject pending = new JSONObject();
                pending.put("action", "complete_task");
                pending.put("taskId", taskId);
                pending.put("timestamp", System.currentTimeMillis());
                ReminNoteStore.appendPendingAction(context, pending);
                pushQuickActionAsync(context, pending);
            } catch (Exception ignored) {
            }
            return;
        }

        if (ACTION_MUTE_ALLDAY.equals(action)) {
            String workDate = intent.getStringExtra(ReminNoteAlarmScheduler.EXTRA_ALLDAY_DATE);
            if (workDate == null || workDate.isEmpty()) return;
            ReminNoteAlarmScheduler.cancelAllDayNormalAlarms(context, workDate);
            showToast(context, "今日全天普通提醒已静默");
            try {
                JSONObject pending = new JSONObject();
                pending.put("action", "mute_allday");
                pending.put("workDate", workDate);
                pending.put("timestamp", System.currentTimeMillis());
                ReminNoteStore.appendPendingAction(context, pending);
                pushQuickActionAsync(context, pending);
            } catch (Exception ignored) {
            }
        }
    }

    private void showToast(Context context, String message) {
        new Handler(Looper.getMainLooper()).post(() ->
                Toast.makeText(context.getApplicationContext(), message, Toast.LENGTH_SHORT).show()
        );
    }

    private void pushQuickActionAsync(Context context, JSONObject payload) {
        final PendingResult pr = goAsync();
        final Context appCtx = context.getApplicationContext();
        new Thread(() -> {
            HttpURLConnection conn = null;
            try {
                JSONObject cfg = ReminNoteStore.getSyncConfig(appCtx);
                if (!cfg.optBoolean("enabled", false)) return;
                // 仅自建服务器模式支持后台 /api/quick-action 直推；WebDAV 模式待下次开 App 自动同步
                if (!"server".equals(cfg.optString("mode", "webdav"))) return;
                String baseUrl = cfg.optString("serverUrl", "").replaceAll("/+$", "");
                String token = cfg.optString("token", "").trim();
                if (baseUrl.isEmpty() || token.length() < 16) return;

                URL url = new URL(baseUrl + "/api/quick-action");
                conn = (HttpURLConnection) url.openConnection();
                conn.setRequestMethod("POST");
                conn.setConnectTimeout(8000);
                conn.setReadTimeout(8000);
                conn.setDoOutput(true);
                conn.setRequestProperty("Authorization", "Bearer " + token);
                conn.setRequestProperty("Content-Type", "application/json; charset=utf-8");

                byte[] bytes = payload.toString().getBytes(StandardCharsets.UTF_8);
                try (OutputStream os = conn.getOutputStream()) {
                    os.write(bytes);
                }
                conn.getResponseCode();
            } catch (Exception ignored) {
                // 失败不影响本地 pending 队列，下次开 App 自动补同步
            } finally {
                if (conn != null) conn.disconnect();
                pr.finish();
            }
        }).start();
    }
}
