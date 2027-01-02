package com.wakawaka12.reminnote.mobile;

import android.content.Context;
import android.content.Intent;
import android.widget.RemoteViews;
import android.widget.RemoteViewsService;

import androidx.core.content.ContextCompat;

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
            rv.setTextViewText(R.id.widget_item_time, timeLabel);
            rv.setInt(
                    R.id.widget_item_row,
                    "setBackgroundResource",
                    isAnime
                            ? R.drawable.widget_row_anime_bg
                            : urgent
                            ? R.drawable.widget_row_urgent_bg
                            : R.drawable.widget_row_bg
            );
            rv.setTextColor(
                    R.id.widget_item_time,
                    ContextCompat.getColor(
                            ctx,
                            isAnime
                                    ? R.color.widget_anime
                                    : urgent
                                    ? R.color.widget_urgent
                                    : R.color.widget_text_secondary
                    )
            );
            rv.setViewVisibility(R.id.widget_item_check, android.view.View.VISIBLE);
            rv.setImageViewResource(
                    R.id.widget_item_check,
                    isAnime
                            ? R.drawable.ic_widget_anime
                            : urgent
                            ? R.drawable.widget_check_ring_urgent
                            : R.drawable.widget_check_ring
            );

            if (!isAnime) {
                Intent fillIn = new Intent();
                fillIn.putExtra(ReminNoteAlarmScheduler.EXTRA_TASK_ID, taskId);
                rv.setOnClickFillInIntent(R.id.widget_item_check, fillIn);

                Intent openTaskFillIn = new Intent();
                openTaskFillIn.putExtra(ReminNoteActionReceiver.EXTRA_OPEN_TAB, "schedule");
                rv.setOnClickFillInIntent(R.id.widget_item_row, openTaskFillIn);
                rv.setOnClickFillInIntent(R.id.widget_item_title, openTaskFillIn);
                rv.setOnClickFillInIntent(R.id.widget_item_time, openTaskFillIn);
            } else {
                Intent openAnimeFillIn = new Intent();
                openAnimeFillIn.putExtra(ReminNoteActionReceiver.EXTRA_OPEN_TAB, "anime");
                rv.setOnClickFillInIntent(R.id.widget_item_row, openAnimeFillIn);
                rv.setOnClickFillInIntent(R.id.widget_item_check, openAnimeFillIn);
                rv.setOnClickFillInIntent(R.id.widget_item_title, openAnimeFillIn);
                rv.setOnClickFillInIntent(R.id.widget_item_time, openAnimeFillIn);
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
