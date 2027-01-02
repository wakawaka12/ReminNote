package com.wakawaka12.reminnote.mobile;

import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONArray;
import org.json.JSONObject;

public final class ReminNoteStore {
    private static final String PREFS = "reminnote_native";
    private static final String KEY_ALARMS = "alarms_json";
    private static final String KEY_ALARM_IDS = "alarm_ids_json";
    private static final String KEY_WIDGET = "widget_json";
    private static final String KEY_SYNC = "sync_config_json";
    private static final String KEY_PENDING_ACTIONS = "pending_actions_json";

    public static volatile JSONObject pendingShare = null;
    public static volatile boolean openCaptureFlag = false;

    private ReminNoteStore() {}

    private static SharedPreferences prefs(Context ctx) {
        return ctx.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    public static void saveAlarmsJson(Context ctx, String json) {
        prefs(ctx).edit().putString(KEY_ALARMS, json == null ? "[]" : json).apply();
    }

    public static String getAlarmsJson(Context ctx) {
        return prefs(ctx).getString(KEY_ALARMS, "[]");
    }

    public static void saveScheduledAlarmIds(Context ctx, JSONArray ids) {
        prefs(ctx).edit().putString(KEY_ALARM_IDS, ids == null ? "[]" : ids.toString()).apply();
    }

    public static JSONArray getScheduledAlarmIds(Context ctx) {
        try {
            return new JSONArray(prefs(ctx).getString(KEY_ALARM_IDS, "[]"));
        } catch (Exception e) {
            return new JSONArray();
        }
    }

    public static void saveWidgetJson(Context ctx, String json) {
        prefs(ctx).edit().putString(KEY_WIDGET, json == null ? "{}" : json).apply();
    }

    public static String getWidgetJson(Context ctx) {
        return prefs(ctx).getString(KEY_WIDGET, "{}");
    }

    public static void saveSyncConfigJson(Context ctx, String json) {
        prefs(ctx).edit().putString(KEY_SYNC, json == null ? "{}" : json).apply();
    }

    public static JSONObject getSyncConfig(Context ctx) {
        try {
            return new JSONObject(prefs(ctx).getString(KEY_SYNC, "{}"));
        } catch (Exception e) {
            return new JSONObject();
        }
    }

    public static synchronized void appendPendingAction(Context ctx, JSONObject action) {
        try {
            JSONArray arr = new JSONArray(prefs(ctx).getString(KEY_PENDING_ACTIONS, "[]"));
            arr.put(action);
            prefs(ctx).edit().putString(KEY_PENDING_ACTIONS, arr.toString()).apply();
        } catch (Exception ignored) {
        }
    }

    public static synchronized String drainPendingActionsJson(Context ctx) {
        String current = prefs(ctx).getString(KEY_PENDING_ACTIONS, "[]");
        prefs(ctx).edit().putString(KEY_PENDING_ACTIONS, "[]").apply();
        return current;
    }

    /**
     * 后台静默打卡后立即从桌面小组件快照里移除对应任务并刷新计数。
     */
    public static synchronized void removeTaskFromWidgetSnapshot(Context ctx, String taskId) {
        if (taskId == null || taskId.isEmpty()) return;
        try {
            JSONObject obj = new JSONObject(getWidgetJson(ctx));
            JSONArray tasks = obj.optJSONArray("tasks");
            if (tasks == null) return;
            JSONArray next = new JSONArray();
            boolean removed = false;
            for (int i = 0; i < tasks.length(); i++) {
                JSONObject item = tasks.optJSONObject(i);
                if (item == null) continue;
                if (taskId.equals(item.optString("id"))) {
                    removed = true;
                    continue;
                }
                next.put(item);
            }
            if (removed) {
                obj.put("tasks", next);
                int openCount = Math.max(0, obj.optInt("openCount", next.length()) - 1);
                obj.put("openCount", openCount);
                if (next.length() == 0) {
                    obj.put("nextHint", "今日已轻松完成");
                } else {
                    JSONObject first = next.optJSONObject(0);
                    if (first != null) {
                        obj.put("nextHint", "下一条：" + first.optString("timeLabel") + " " + first.optString("title"));
                    }
                }
                saveWidgetJson(ctx, obj.toString());
            }
        } catch (Exception ignored) {
        }
    }
}
