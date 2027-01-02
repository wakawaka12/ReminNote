package com.wakawaka12.reminnote.mobile;

import android.Manifest;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;

import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;

public class ReminNoteAlarmReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        ReminNoteAlarmScheduler.ensureChannels(context);
        int id = intent.getIntExtra(ReminNoteAlarmScheduler.EXTRA_ALARM_ID, (int) (System.currentTimeMillis() & 0x7fffffff));
        String title = intent.getStringExtra(ReminNoteAlarmScheduler.EXTRA_TITLE);
        String body = intent.getStringExtra(ReminNoteAlarmScheduler.EXTRA_BODY);
        String channelKey = intent.getStringExtra(ReminNoteAlarmScheduler.EXTRA_CHANNEL);
        boolean urgent = intent.getBooleanExtra(ReminNoteAlarmScheduler.EXTRA_URGENT, false);
        String taskId = intent.getStringExtra(ReminNoteAlarmScheduler.EXTRA_TASK_ID);
        String allDayDate = intent.getStringExtra(ReminNoteAlarmScheduler.EXTRA_ALLDAY_DATE);
        boolean canComplete = intent.getBooleanExtra(ReminNoteAlarmScheduler.EXTRA_CAN_COMPLETE, false);
        boolean canSnooze = intent.getBooleanExtra(ReminNoteAlarmScheduler.EXTRA_CAN_SNOOZE, false);
        boolean canMute = intent.getBooleanExtra(ReminNoteAlarmScheduler.EXTRA_CAN_MUTE, false);

        showNotification(
                context,
                id,
                title == null ? "ReminNote 提醒" : title,
                body == null ? "" : body,
                channelKey == null ? "timed" : channelKey,
                urgent,
                taskId == null ? "" : taskId,
                allDayDate == null ? "" : allDayDate,
                canComplete,
                canSnooze,
                canMute
        );
    }

    public static void showNotification(
            Context context,
            int id,
            String title,
            String body,
            String channelKey,
            boolean urgent,
            String taskId,
            String allDayDate,
            boolean canComplete,
            boolean canSnooze,
            boolean canMute
    ) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            if (ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS)
                    != PackageManager.PERMISSION_GRANTED) {
                return;
            }
        }

        String channelId = "urgent".equals(channelKey)
                ? ReminNoteAlarmScheduler.CHANNEL_URGENT
                : "anime".equals(channelKey)
                ? ReminNoteAlarmScheduler.CHANNEL_ANIME
                : "allday".equals(channelKey)
                ? ReminNoteAlarmScheduler.CHANNEL_ALLDAY
                : ReminNoteAlarmScheduler.CHANNEL_TIMED;

        Intent openApp = new Intent(context, MainActivity.class);
        openApp.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        if ("anime".equals(channelKey)) {
            openApp.putExtra(ReminNoteActionReceiver.EXTRA_OPEN_TAB, "anime");
        }
        PendingIntent contentPi = PendingIntent.getActivity(
                context,
                id,
                openApp,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, channelId)
                .setSmallIcon(R.drawable.ic_stat_reminnote)
                .setContentTitle(title)
                .setContentText(body)
                .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
                .setContentIntent(contentPi)
                .setAutoCancel(true)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                .setPriority(urgent ? NotificationCompat.PRIORITY_MAX : NotificationCompat.PRIORITY_HIGH)
                .setCategory(urgent ? NotificationCompat.CATEGORY_ALARM : NotificationCompat.CATEGORY_REMINDER);

        if (canComplete && !taskId.isEmpty()) {
            Intent doneIntent = new Intent(context, ReminNoteActionReceiver.class);
            doneIntent.setAction(ReminNoteActionReceiver.ACTION_COMPLETE_TASK);
            doneIntent.putExtra(ReminNoteAlarmScheduler.EXTRA_ALARM_ID, id);
            doneIntent.putExtra(ReminNoteAlarmScheduler.EXTRA_TASK_ID, taskId);
            PendingIntent donePi = PendingIntent.getBroadcast(
                    context,
                    id * 10 + 1,
                    doneIntent,
                    PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
            );
            builder.addAction(0, "已完成", donePi);
        }

        if (canSnooze) {
            Intent snoozeIntent = new Intent(context, ReminNoteActionReceiver.class);
            snoozeIntent.setAction(ReminNoteActionReceiver.ACTION_SNOOZE_TASK);
            snoozeIntent.putExtra(ReminNoteAlarmScheduler.EXTRA_ALARM_ID, id);
            snoozeIntent.putExtra(ReminNoteAlarmScheduler.EXTRA_TITLE, title);
            snoozeIntent.putExtra(ReminNoteAlarmScheduler.EXTRA_BODY, body);
            snoozeIntent.putExtra(ReminNoteAlarmScheduler.EXTRA_TASK_ID, taskId);
            snoozeIntent.putExtra(ReminNoteAlarmScheduler.EXTRA_CHANNEL, channelKey);
            snoozeIntent.putExtra(ReminNoteAlarmScheduler.EXTRA_URGENT, urgent);
            PendingIntent snoozePi = PendingIntent.getBroadcast(
                    context,
                    id * 10 + 2,
                    snoozeIntent,
                    PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
            );
            builder.addAction(0, "稍后15分", snoozePi);
        }

        if (canMute && !allDayDate.isEmpty()) {
            Intent muteIntent = new Intent(context, ReminNoteActionReceiver.class);
            muteIntent.setAction(ReminNoteActionReceiver.ACTION_MUTE_ALLDAY);
            muteIntent.putExtra(ReminNoteAlarmScheduler.EXTRA_ALARM_ID, id);
            muteIntent.putExtra(ReminNoteAlarmScheduler.EXTRA_ALLDAY_DATE, allDayDate);
            PendingIntent mutePi = PendingIntent.getBroadcast(
                    context,
                    id * 10 + 3,
                    muteIntent,
                    PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
            );
            builder.addAction(0, "今日静默", mutePi);
        }

        NotificationManagerCompat.from(context).notify(id, builder.build());
    }
}
