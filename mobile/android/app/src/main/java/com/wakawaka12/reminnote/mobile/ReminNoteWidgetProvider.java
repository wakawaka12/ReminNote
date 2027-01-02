package com.wakawaka12.reminnote.mobile;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.view.View;
import android.widget.RemoteViews;

import org.json.JSONArray;
import org.json.JSONObject;

public class ReminNoteWidgetProvider extends AppWidgetProvider {
    public static final String EXTRA_OPEN_CAPTURE = "open_quick_capture";

    @Override
    public void onUpdate(Context context, AppWidgetManager appWidgetManager, int[] appWidgetIds) {
        for (int appWidgetId : appWidgetIds) {
            updateOne(context, appWidgetManager, appWidgetId);
        }
    }

    public static void refreshAll(Context context) {
        AppWidgetManager mgr = AppWidgetManager.getInstance(context);
        int[] ids = mgr.getAppWidgetIds(new ComponentName(context, ReminNoteWidgetProvider.class));
        if (ids == null || ids.length == 0) return;
        mgr.notifyAppWidgetViewDataChanged(ids, R.id.widget_list);
        for (int id : ids) {
            updateOne(context, mgr, id);
        }
    }

    private static void updateOne(Context context, AppWidgetManager mgr, int appWidgetId) {
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_reminnote);

        String dateLabel = "今日日程";
        int openCount = 0;
        int overdueCount = 0;
        boolean hasTasks = false;
        try {
            JSONObject obj = new JSONObject(ReminNoteStore.getWidgetJson(context));
            dateLabel = obj.optString("dateLabel", dateLabel);
            openCount = obj.optInt("openCount", 0);
            overdueCount = obj.optInt("overdueCount", 0);
            JSONArray tasks = obj.optJSONArray("tasks");
            hasTasks = tasks != null && tasks.length() > 0;
        } catch (Exception ignored) {
        }

        views.setTextViewText(R.id.widget_date, dateLabel);
        views.setTextViewText(R.id.widget_count, openCount + " 项");
        if (overdueCount > 0) {
            views.setTextViewText(R.id.widget_overdue_badge, "逾期 " + overdueCount);
            views.setViewVisibility(R.id.widget_overdue_badge, View.VISIBLE);
        } else {
            views.setViewVisibility(R.id.widget_overdue_badge, View.GONE);
        }
        views.setViewVisibility(R.id.widget_empty, hasTasks ? View.GONE : View.VISIBLE);
        views.setViewVisibility(R.id.widget_list, hasTasks ? View.VISIBLE : View.GONE);

        // 点击头部打开 App
        Intent openIntent = new Intent(context, MainActivity.class);
        openIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent openPi = PendingIntent.getActivity(
                context,
                1000 + appWidgetId,
                openIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
        views.setOnClickPendingIntent(R.id.widget_header_area, openPi);

        // 点击 + 按钮打开速记面板
        Intent captureIntent = new Intent(context, MainActivity.class);
        captureIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        captureIntent.putExtra(EXTRA_OPEN_CAPTURE, true);
        PendingIntent capturePi = PendingIntent.getActivity(
                context,
                2000 + appWidgetId,
                captureIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
        views.setOnClickPendingIntent(R.id.widget_add_btn, capturePi);

        // 绑定任务列表 RemoteViewsService
        Intent svcIntent = new Intent(context, ReminNoteWidgetService.class);
        svcIntent.putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, appWidgetId);
        svcIntent.setData(Uri.parse(svcIntent.toUri(Intent.URI_INTENT_SCHEME)));
        views.setRemoteAdapter(R.id.widget_list, svcIntent);
        views.setEmptyView(R.id.widget_list, R.id.widget_empty);

        // 行内勾选打卡模板（fillInIntent 必须使用 MUTABLE flag）
        Intent completeTemplate = new Intent(context, ReminNoteActionReceiver.class);
        completeTemplate.setAction(ReminNoteActionReceiver.ACTION_COMPLETE_TASK);
        int templateFlags = PendingIntent.FLAG_UPDATE_CURRENT |
                (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S
                        ? PendingIntent.FLAG_MUTABLE
                        : 0);
        PendingIntent templatePi = PendingIntent.getBroadcast(
                context,
                3000 + appWidgetId,
                completeTemplate,
                templateFlags
        );
        views.setPendingIntentTemplate(R.id.widget_list, templatePi);

        mgr.updateAppWidget(appWidgetId, views);
    }
}
