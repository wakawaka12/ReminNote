package com.wakawaka12.reminnote.mobile;

import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.view.View;
import android.widget.RemoteViews;
import android.widget.RemoteViewsService;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

public class ReminNoteWidgetService extends RemoteViewsService {
    @Override
    public RemoteViewsFactory onGetViewFactory(Intent intent) {
        return new TaskListFactory(getApplicationContext());
    }

    private static final class TaskListFactory implements RemoteViewsFactory {
        private final Context ctx;
        private final List<JSONObject> items = new ArrayList<>();

        TaskListFactory(Context ctx) {
            this.ctx = ctx;
        }

        @Override
        public void onCreate() {
            loadItems();
        }

        @Override
        public void onDataSetChanged() {
            loadItems();
        }

        private void loadItems() {
            items.clear();
            try {
                JSONObject obj = new JSONObject(ReminNoteStore.getWidgetJson(ctx));
                JSONArray tasks = obj.optJSONArray("tasks");
                if (tasks == null) return;
                for (int i = 0; i < tasks.length(); i++) {
                    JSONObject item = tasks.optJSONObject(i);
                    if (item != null) items.add(item);
                }
            } catch (Exception ignored) {
            }
        }

        @Override
        public void onDestroy() {
            items.clear();
        }

        @Override
        public int getCount() {
            return items.size();
        }

        @Override
        public RemoteViews getViewAt(int position) {
            if (position < 0 || position >= items.size()) return null;
            JSONObject item = items.get(position);
            String taskId = item.optString("id", "");
            String title = item.optString("title", "");
            String timeLabel = item.optString("timeLabel", "全天");
            boolean urgent = item.optBoolean("urgent", false);
            boolean isAnime = item.optBoolean("isAnime", false);

            RemoteViews rv = new RemoteViews(ctx.getPackageName(), R.layout.widget_reminnote_item);
            rv.setTextViewText(R.id.widget_item_title, title);
            rv.setInt(
                    R.id.widget_item_row,
                    "setBackgroundResource",
                    isAnime
                            ? R.drawable.widget_row_anime_bg
                            : urgent
                            ? R.drawable.widget_row_urgent_bg
                            : R.drawable.widget_row_bg
            );
            // 通过 3 个纯 XML @color 着色的 TextView 切换可见性，避免系统切深浅色时字色卡死
            rv.setTextViewText(R.id.widget_item_time_normal, timeLabel);
            rv.setTextViewText(R.id.widget_item_time_urgent, timeLabel);
            rv.setTextViewText(R.id.widget_item_time_anime, timeLabel);
            rv.setViewVisibility(R.id.widget_item_time_normal, !isAnime && !urgent ? View.VISIBLE : View.GONE);
            rv.setViewVisibility(R.id.widget_item_time_urgent, !isAnime && urgent ? View.VISIBLE : View.GONE);
            rv.setViewVisibility(R.id.widget_item_time_anime, isAnime ? View.VISIBLE : View.GONE);

            rv.setViewVisibility(R.id.widget_item_check, View.VISIBLE);
            rv.setImageViewResource(
                    R.id.widget_item_check,
                    isAnime
                            ? R.drawable.ic_widget_anime
                            : urgent
                            ? R.drawable.widget_check_ring_urgent
                            : R.drawable.widget_check_ring
            );

            String openTab = isAnime ? "anime" : "schedule";
            int openTimeViewId = isAnime
                    ? R.id.widget_item_time_anime
                    : urgent
                    ? R.id.widget_item_time_urgent
                    : R.id.widget_item_time_normal;

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                // API 31+ 直接使用 PendingIntent.getActivity 绕开 Android 14/15 及国产 ROM 的 BAL 拦截
                Intent openIntent = new Intent(ctx, MainActivity.class);
                openIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
                openIntent.putExtra(ReminNoteActionReceiver.EXTRA_OPEN_TAB, openTab);
                PendingIntent openPi = PendingIntent.getActivity(
                        ctx,
                        isAnime ? 4001 : 4000,
                        openIntent,
                        PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
                );
                RemoteViews.RemoteResponse openResponse = RemoteViews.RemoteResponse.fromPendingIntent(openPi);
                rv.setOnClickResponse(R.id.widget_item_row, openResponse);
                rv.setOnClickResponse(R.id.widget_item_title, openResponse);
                rv.setOnClickResponse(openTimeViewId, openResponse);
                if (isAnime) {
                    rv.setOnClickResponse(R.id.widget_item_check, openResponse);
                } else {
                    Intent fillIn = new Intent();
                    fillIn.putExtra(ReminNoteAlarmScheduler.EXTRA_TASK_ID, taskId);
                    rv.setOnClickFillInIntent(R.id.widget_item_check, fillIn);
                }
            } else {
                Intent openFillIn = new Intent();
                openFillIn.putExtra(ReminNoteActionReceiver.EXTRA_OPEN_TAB, openTab);
                rv.setOnClickFillInIntent(R.id.widget_item_row, openFillIn);
                rv.setOnClickFillInIntent(R.id.widget_item_title, openFillIn);
                rv.setOnClickFillInIntent(openTimeViewId, openFillIn);
                if (isAnime) {
                    rv.setOnClickFillInIntent(R.id.widget_item_check, openFillIn);
                } else {
                    Intent fillIn = new Intent();
                    fillIn.putExtra(ReminNoteAlarmScheduler.EXTRA_TASK_ID, taskId);
                    rv.setOnClickFillInIntent(R.id.widget_item_check, fillIn);
                }
            }
            return rv;
        }

        @Override
        public RemoteViews getLoadingView() {
            return null;
        }

        @Override
        public int getViewTypeCount() {
            return 1;
        }

        @Override
        public long getItemId(int position) {
            return position;
        }

        @Override
        public boolean hasStableIds() {
            return false;
        }
    }
}
