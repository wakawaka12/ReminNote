package com.wakawaka12.reminnote.mobile;

import android.app.AlarmManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;

import org.json.JSONArray;
import org.json.JSONObject;

public final class ReminNoteAlarmScheduler {
    public static final String CHANNEL_URGENT = "reminnote_urgent";
    public static final String CHANNEL_ANIME = "reminnote_anime";
    public static final String CHANNEL_TIMED = "reminnote_timed";
    public static final String CHANNEL_ALLDAY = "reminnote_allday";

    public static final String EXTRA_ALARM_ID = "alarm_id";
    public static final String EXTRA_TITLE = "title";
    public static final String EXTRA_BODY = "body";
    public static final String EXTRA_CHANNEL = "channel";
    public static final String EXTRA_URGENT = "urgent";
    public static final String EXTRA_TASK_ID = "task_id";
    public static final String EXTRA_ALLDAY_DATE = "allday_date";
    public static final String EXTRA_CAN_COMPLETE = "can_complete";
    public static final String EXTRA_CAN_SNOOZE = "can_snooze";
    public static final String EXTRA_CAN_MUTE = "can_mute";

    private ReminNoteAlarmScheduler() {}

    public static void ensureChannels(Context ctx) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;

        if (nm.getNotificationChannel(CHANNEL_URGENT) == null) {
            NotificationChannel urgent = new NotificationChannel(
                    CHANNEL_URGENT,
                    "紧急提醒",
                    NotificationManager.IMPORTANCE_HIGH
            );
            urgent.setDescription("紧急日程与全天关键提醒（强提示音与震动）");
            urgent.enableVibration(true);
            urgent.setVibrationPattern(new long[]{0, 350, 180, 350, 180, 500});
            urgent.setBypassDnd(true);
            Uri alarmSound = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION);
            AudioAttributes attrs = new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_ALARM)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .build();
            urgent.setSound(alarmSound, attrs);
            nm.createNotificationChannel(urgent);
        }

        if (nm.getNotificationChannel(CHANNEL_ANIME) == null) {
            NotificationChannel anime = new NotificationChannel(
                    CHANNEL_ANIME,
                    "追番更新",
                    NotificationManager.IMPORTANCE_HIGH
            );
            anime.setDescription("连载新番熟肉就绪防剧透提醒");
            anime.enableVibration(true);
            nm.createNotificationChannel(anime);
        }

        if (nm.getNotificationChannel(CHANNEL_TIMED) == null) {
            NotificationChannel timed = new NotificationChannel(
                    CHANNEL_TIMED,
                    "日程提醒",
                    NotificationManager.IMPORTANCE_HIGH
            );
            timed.setDescription("定时日程与补剂准点提醒");
            timed.enableVibration(true);
            nm.createNotificationChannel(timed);
        }

        if (nm.getNotificationChannel(CHANNEL_ALLDAY) == null) {
            NotificationChannel allday = new NotificationChannel(
                    CHANNEL_ALLDAY,
                    "全天与预告",
                    NotificationManager.IMPORTANCE_DEFAULT
            );
            allday.setDescription("全天计划防遗忘与提前 1 天晚间预告");
            nm.createNotificationChannel(allday);
        }
    }

    public static boolean canScheduleExact(Context ctx) {
        AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return false;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            return am.canScheduleExactAlarms();
        }
        return true;
    }

    public static void rescheduleAll(Context ctx, String alarmsJson) {
        ensureChannels(ctx);
        AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;

        // 取消上次排期的闹钟
        JSONArray oldIds = ReminNoteStore.getScheduledAlarmIds(ctx);
        for (int i = 0; i < oldIds.length(); i++) {
            int id = oldIds.optInt(i, -1);
            if (id < 0) continue;
            Intent cancelIntent = new Intent(ctx, ReminNoteAlarmReceiver.class);
            PendingIntent pi = PendingIntent.getBroadcast(
                    ctx,
                    id,
                    cancelIntent,
                    PendingIntent.FLAG_NO_CREATE | PendingIntent.FLAG_IMMUTABLE
            );
            if (pi != null) {
                am.cancel(pi);
                pi.cancel();
            }
        }

        JSONArray nextIds = new JSONArray();
        long now = System.currentTimeMillis();
        try {
            JSONArray list = new JSONArray(alarmsJson == null ? "[]" : alarmsJson);
            for (int i = 0; i < list.length(); i++) {
                JSONObject item = list.optJSONObject(i);
                if (item == null) continue;
                int id = item.optInt("id", 0);
                long triggerAt = item.optLong("triggerAt", 0L);
                if (id <= 0 || triggerAt <= now + 1500L) continue;

                Intent intent = new Intent(ctx, ReminNoteAlarmReceiver.class);
                intent.putExtra(EXTRA_ALARM_ID, id);
                intent.putExtra(EXTRA_TITLE, item.optString("title", "ReminNote 提醒"));
                intent.putExtra(EXTRA_BODY, item.optString("body", ""));
                intent.putExtra(EXTRA_CHANNEL, item.optString("channel", "timed"));
                intent.putExtra(EXTRA_URGENT, item.optBoolean("urgent", false));
                intent.putExtra(EXTRA_TASK_ID, item.isNull("taskId") ? "" : item.optString("taskId", ""));
                intent.putExtra(EXTRA_ALLDAY_DATE, item.isNull("allDayWorkDate") ? "" : item.optString("allDayWorkDate", ""));
                intent.putExtra(EXTRA_CAN_COMPLETE, item.optBoolean("canComplete", false));
                intent.putExtra(EXTRA_CAN_SNOOZE, item.optBoolean("canSnooze", false));
                intent.putExtra(EXTRA_CAN_MUTE, item.optBoolean("canMuteToday", false));

                PendingIntent pi = PendingIntent.getBroadcast(
                        ctx,
                        id,
                        intent,
                        PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
                );
                scheduleSingle(ctx, am, triggerAt, pi, item.optBoolean("urgent", false));
                nextIds.put(id);
            }
        } catch (Exception ignored) {
        }
        ReminNoteStore.saveScheduledAlarmIds(ctx, nextIds);

        // 重建有效贪睡闹钟，并自动清理已在其他设备/端内完成的任务贪睡
        java.util.HashSet<String> openTaskIds = new java.util.HashSet<>();
        boolean hasOpenTaskIds = false;
        try {
            JSONObject widgetObj = new JSONObject(ReminNoteStore.getWidgetJson(ctx));
            if (widgetObj.has("openTaskIds")) {
                hasOpenTaskIds = true;
                JSONArray openArr = widgetObj.optJSONArray("openTaskIds");
                if (openArr != null) {
                    for (int i = 0; i < openArr.length(); i++) {
                        String tid = openArr.optString(i, "");
                        if (!tid.isEmpty()) openTaskIds.add(tid);
                    }
                }
            }
        } catch (Exception ignored) {
        }

        JSONArray activeSnoozes = ReminNoteStore.getActiveSnoozeAlarms(ctx);
        JSONArray keepSnoozes = new JSONArray();
        for (int i = 0; i < activeSnoozes.length(); i++) {
            JSONObject s = activeSnoozes.optJSONObject(i);
            if (s == null) continue;
            int sid = s.optInt("id", -1);
            long triggerAt = s.optLong("triggerAt", 0L);
            String tid = s.optString("taskId", "");
            if (sid <= 0 || triggerAt <= now + 1500L) continue;
            if (!tid.isEmpty() && hasOpenTaskIds && !openTaskIds.contains(tid)) {
                cancelSingleAlarmId(ctx, am, sid);
                continue;
            }
            boolean urgent = s.optBoolean("urgent", false);
            String channel = s.optString("channel", urgent ? "urgent" : "timed");
            Intent si = new Intent(ctx, ReminNoteAlarmReceiver.class);
            si.putExtra(EXTRA_ALARM_ID, sid);
            si.putExtra(EXTRA_TITLE, s.optString("title", "ReminNote 提醒"));
            si.putExtra(EXTRA_BODY, s.optString("body", ""));
            si.putExtra(EXTRA_CHANNEL, channel);
            si.putExtra(EXTRA_URGENT, urgent);
            si.putExtra(EXTRA_TASK_ID, tid);
            si.putExtra(EXTRA_ALLDAY_DATE, "");
            si.putExtra(EXTRA_CAN_COMPLETE, !tid.isEmpty());
            si.putExtra(EXTRA_CAN_SNOOZE, true);
            si.putExtra(EXTRA_CAN_MUTE, false);
            PendingIntent spi = PendingIntent.getBroadcast(
                    ctx,
                    sid,
                    si,
                    PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
            );
            scheduleSingle(ctx, am, triggerAt, spi, urgent);
            keepSnoozes.put(s);
        }
        ReminNoteStore.saveSnoozeAlarms(ctx, keepSnoozes);
    }

    public static void scheduleSnooze(
            Context ctx,
            int baseId,
            String title,
            String body,
            String taskId,
            String channel,
            boolean urgent,
            long delayMs
    ) {
        ensureChannels(ctx);
        AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;

        String effectiveChannel = (channel == null || channel.isEmpty()) ? (urgent ? "urgent" : "timed") : channel;
        int snoozeId = ((Math.abs(baseId + 7777)) % 199_999_900) + 100;
        long triggerAt = System.currentTimeMillis() + delayMs;
        Intent intent = new Intent(ctx, ReminNoteAlarmReceiver.class);
        intent.putExtra(EXTRA_ALARM_ID, snoozeId);
        intent.putExtra(EXTRA_TITLE, title);
        intent.putExtra(EXTRA_BODY, body);
        intent.putExtra(EXTRA_CHANNEL, effectiveChannel);
        intent.putExtra(EXTRA_URGENT, urgent);
        intent.putExtra(EXTRA_TASK_ID, taskId == null ? "" : taskId);
        intent.putExtra(EXTRA_ALLDAY_DATE, "");
        intent.putExtra(EXTRA_CAN_COMPLETE, taskId != null && !taskId.isEmpty());
        intent.putExtra(EXTRA_CAN_SNOOZE, true);
        intent.putExtra(EXTRA_CAN_MUTE, false);

        PendingIntent pi = PendingIntent.getBroadcast(
                ctx,
                snoozeId,
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
        scheduleSingle(ctx, am, triggerAt, pi, urgent);
        ReminNoteStore.addSnoozeAlarm(ctx, snoozeId, taskId, title, body, effectiveChannel, urgent, triggerAt);
    }

    public static void cancelTaskAlarms(Context ctx, String taskId) {
        if (taskId == null || taskId.isEmpty()) return;
        AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;
        try {
            JSONArray list = new JSONArray(ReminNoteStore.getAlarmsJson(ctx));
            for (int i = 0; i < list.length(); i++) {
                JSONObject item = list.optJSONObject(i);
                if (item == null || !taskId.equals(item.optString("taskId", ""))) continue;
                int id = item.optInt("id", -1);
                if (id < 0) continue;
                cancelSingleAlarmId(ctx, am, id);
                cancelSingleAlarmId(ctx, am, ((Math.abs(id + 7777)) % 199_999_900) + 100);
            }
            JSONArray snoozeIds = ReminNoteStore.removeSnoozeAlarmsForTask(ctx, taskId);
            for (int i = 0; i < snoozeIds.length(); i++) {
                int sid = snoozeIds.optInt(i, -1);
                if (sid >= 0) cancelSingleAlarmId(ctx, am, sid);
            }
        } catch (Exception ignored) {
        }
    }

    public static void cancelAllDayNormalAlarms(Context ctx, String workDate) {
        if (workDate == null || workDate.isEmpty()) return;
        AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;
        try {
            JSONArray list = new JSONArray(ReminNoteStore.getAlarmsJson(ctx));
            for (int i = 0; i < list.length(); i++) {
                JSONObject item = list.optJSONObject(i);
                if (item == null) continue;
                if (item.optBoolean("urgent", false)) continue;
                if (!"allday".equals(item.optString("channel", ""))) continue;
                if (!workDate.equals(item.optString("allDayWorkDate", ""))) continue;
                int id = item.optInt("id", -1);
                if (id >= 0) cancelSingleAlarmId(ctx, am, id);
            }
        } catch (Exception ignored) {
        }
    }

    private static void cancelSingleAlarmId(Context ctx, AlarmManager am, int id) {
        Intent cancelIntent = new Intent(ctx, ReminNoteAlarmReceiver.class);
        PendingIntent pi = PendingIntent.getBroadcast(
                ctx,
                id,
                cancelIntent,
                PendingIntent.FLAG_NO_CREATE | PendingIntent.FLAG_IMMUTABLE
        );
        if (pi != null) {
            am.cancel(pi);
            pi.cancel();
        }
    }

    private static void scheduleSingle(
            Context ctx,
            AlarmManager am,
            long triggerAt,
            PendingIntent pi,
            boolean urgent
    ) {
        boolean exact = canScheduleExact(ctx);
        try {
            if (exact && urgent) {
                Intent showIntent = new Intent(ctx, MainActivity.class);
                PendingIntent showPi = PendingIntent.getActivity(
                        ctx,
                        0,
                        showIntent,
                        PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
                );
                AlarmManager.AlarmClockInfo info = new AlarmManager.AlarmClockInfo(triggerAt, showPi);
                am.setAlarmClock(info, pi);
            } else if (exact) {
                am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pi);
            } else {
                am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pi);
            }
        } catch (SecurityException se) {
            am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pi);
        }
    }
}
