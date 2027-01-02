package com.wakawaka12.reminnote.mobile;

import android.content.Context;

import androidx.annotation.NonNull;
import androidx.work.ExistingPeriodicWorkPolicy;
import androidx.work.PeriodicWorkRequest;
import androidx.work.WorkManager;
import androidx.work.Worker;
import androidx.work.WorkerParameters;

import java.util.concurrent.TimeUnit;

/**
 * 周期性后台续排闹钟与刷新桌面小组件，避免用户超过 7 天未打开 App 导致闹钟断流。
 */
public class ReminNoteRescheduleWorker extends Worker {
    private static final String WORK_NAME = "reminnote_alarm_refresh";

    public ReminNoteRescheduleWorker(@NonNull Context context, @NonNull WorkerParameters params) {
        super(context, params);
    }

    @NonNull
    @Override
    public Result doWork() {
        Context ctx = getApplicationContext();
        ReminNoteAlarmScheduler.rescheduleAll(ctx, ReminNoteStore.getAlarmsJson(ctx));
        ReminNoteWidgetProvider.refreshAll(ctx);
        return Result.success();
    }

    public static void ensureScheduled(Context ctx) {
        try {
            PeriodicWorkRequest req = new PeriodicWorkRequest.Builder(
                    ReminNoteRescheduleWorker.class,
                    12,
                    TimeUnit.HOURS
            ).build();
            WorkManager.getInstance(ctx.getApplicationContext()).enqueueUniquePeriodicWork(
                    WORK_NAME,
                    ExistingPeriodicWorkPolicy.KEEP,
                    req
            );
        } catch (Exception ignored) {
        }
    }
}
