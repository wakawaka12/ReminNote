package com.wakawaka12.reminnote.mobile;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import android.util.Log;

import org.json.JSONArray;
import org.json.JSONObject;

import java.nio.charset.StandardCharsets;
import java.security.KeyStore;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

public final class ReminNoteStore {
    private static final String PREFS = "reminnote_native";
    private static final String KEY_ALARMS = "alarms_json";
    private static final String KEY_ALARM_IDS = "alarm_ids_json";
    private static final String KEY_SNOOZE_ALARMS = "snooze_alarms_json";
    private static final String KEY_WIDGET = "widget_json";
    private static final String KEY_SYNC = "sync_config_json";
    private static final String KEY_SECRETS = "secrets_json";
    private static final String KEY_PENDING_ACTIONS = "pending_actions_json";
    private static final String KEYSTORE_ALIAS = "reminnote_sync_aes_key";
    private static final String ENC_PREFIX = "enc:";

    public static volatile JSONObject pendingShare = null;
    public static volatile boolean openCaptureFlag = false;
    public static volatile String pendingOpenTab = null;

    private ReminNoteStore() {}

    private static SharedPreferences prefs(Context ctx) {
        return ctx.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    private static SecretKey getOrCreateKey() throws Exception {
        KeyStore ks = KeyStore.getInstance("AndroidKeyStore");
        ks.load(null);
        if (ks.containsAlias(KEYSTORE_ALIAS)) {
            return (SecretKey) ks.getKey(KEYSTORE_ALIAS, null);
        }
        KeyGenerator kg = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        KeyGenParameterSpec spec = new KeyGenParameterSpec.Builder(
                KEYSTORE_ALIAS,
                KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT
        )
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build();
        kg.init(spec);
        return kg.generateKey();
    }

    private static String encrypt(String plain) {
        if (plain == null || plain.isEmpty()) return "";
        try {
            SecretKey key = getOrCreateKey();
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, key);
            byte[] iv = cipher.getIV();
            byte[] ct = cipher.doFinal(plain.getBytes(StandardCharsets.UTF_8));
            byte[] combined = new byte[iv.length + ct.length];
            System.arraycopy(iv, 0, combined, 0, iv.length);
            System.arraycopy(ct, 0, combined, iv.length, ct.length);
            return ENC_PREFIX + Base64.encodeToString(combined, Base64.NO_WRAP);
        } catch (Exception e) {
            Log.w("ReminNoteStore", "encrypt failed", e);
            return "";
        }
    }

    private static String decrypt(String stored) {
        if (stored == null || stored.isEmpty()) return "{}";
        if (!stored.startsWith(ENC_PREFIX)) return stored;
        try {
            byte[] combined = Base64.decode(stored.substring(ENC_PREFIX.length()), Base64.NO_WRAP);
            if (combined.length < 13) return "{}";
            byte[] iv = new byte[12];
            byte[] ct = new byte[combined.length - 12];
            System.arraycopy(combined, 0, iv, 0, 12);
            System.arraycopy(combined, 12, ct, 0, ct.length);
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, getOrCreateKey(), new GCMParameterSpec(128, iv));
            return new String(cipher.doFinal(ct), StandardCharsets.UTF_8);
        } catch (Exception e) {
            Log.w("ReminNoteStore", "decrypt failed", e);
            return "{}";
        }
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

    public static synchronized void trackScheduledAlarmId(Context ctx, int id) {
        JSONArray ids = getScheduledAlarmIds(ctx);
        for (int i = 0; i < ids.length(); i++) {
            if (ids.optInt(i, -1) == id) return;
        }
        ids.put(id);
        saveScheduledAlarmIds(ctx, ids);
    }

    public static synchronized void addSnoozeAlarm(
            Context ctx,
            int id,
            String taskId,
            String title,
            String body,
            String channel,
            boolean urgent,
            long triggerAt
    ) {
        try {
            long now = System.currentTimeMillis();
            JSONArray cur = new JSONArray(prefs(ctx).getString(KEY_SNOOZE_ALARMS, "[]"));
            JSONArray next = new JSONArray();
            for (int i = 0; i < cur.length(); i++) {
                JSONObject o = cur.optJSONObject(i);
                if (o == null) continue;
                if (o.optLong("triggerAt", 0L) <= now) continue;
                if (o.optInt("id", -1) == id) continue;
                next.put(o);
            }
            JSONObject entry = new JSONObject();
            entry.put("id", id);
            entry.put("taskId", taskId == null ? "" : taskId);
            entry.put("title", title == null ? "ReminNote 提醒" : title);
            entry.put("body", body == null ? "" : body);
            entry.put("channel", channel == null || channel.isEmpty() ? (urgent ? "urgent" : "timed") : channel);
            entry.put("urgent", urgent);
            entry.put("triggerAt", triggerAt);
            next.put(entry);
            prefs(ctx).edit().putString(KEY_SNOOZE_ALARMS, next.toString()).apply();
        } catch (Exception ignored) {
        }
    }

    public static synchronized JSONArray getActiveSnoozeAlarms(Context ctx) {
        JSONArray active = new JSONArray();
        try {
            long now = System.currentTimeMillis();
            JSONArray cur = new JSONArray(prefs(ctx).getString(KEY_SNOOZE_ALARMS, "[]"));
            for (int i = 0; i < cur.length(); i++) {
                JSONObject o = cur.optJSONObject(i);
                if (o == null) continue;
                if (o.optLong("triggerAt", 0L) > now) active.put(o);
            }
        } catch (Exception ignored) {
        }
        return active;
    }

    public static synchronized void saveSnoozeAlarms(Context ctx, JSONArray arr) {
        prefs(ctx).edit().putString(KEY_SNOOZE_ALARMS, arr == null ? "[]" : arr.toString()).apply();
    }

    public static synchronized JSONArray removeSnoozeAlarmsForTask(Context ctx, String taskId) {
        JSONArray removedIds = new JSONArray();
        if (taskId == null || taskId.isEmpty()) return removedIds;
        try {
            long now = System.currentTimeMillis();
            JSONArray cur = new JSONArray(prefs(ctx).getString(KEY_SNOOZE_ALARMS, "[]"));
            JSONArray keep = new JSONArray();
            for (int i = 0; i < cur.length(); i++) {
                JSONObject o = cur.optJSONObject(i);
                if (o == null) continue;
                if (taskId.equals(o.optString("taskId", ""))) {
                    removedIds.put(o.optInt("id", -1));
                } else if (o.optLong("triggerAt", 0L) > now) {
                    keep.put(o);
                }
            }
            prefs(ctx).edit().putString(KEY_SNOOZE_ALARMS, keep.toString()).apply();
        } catch (Exception ignored) {
        }
        return removedIds;
    }

    public static synchronized boolean saveSecret(Context ctx, String key, String value) {
        if (key == null || key.isEmpty()) return false;
        try {
            JSONObject secrets = getSecretsJson(ctx);
            if (value == null || value.isEmpty()) {
                secrets.remove(key);
            } else {
                secrets.put(key, value);
            }
            String enc = encrypt(secrets.toString());
            if (!enc.isEmpty()) {
                prefs(ctx).edit().putString(KEY_SECRETS, enc).apply();
                return true;
            }
            return false;
        } catch (Exception e) {
            Log.w("ReminNoteStore", "saveSecret failed", e);
            return false;
        }
    }

    public static synchronized JSONObject getSecretsJson(Context ctx) {
        try {
            return new JSONObject(decrypt(prefs(ctx).getString(KEY_SECRETS, "{}")));
        } catch (Exception e) {
            return new JSONObject();
        }
    }

    public static void saveWidgetJson(Context ctx, String json) {
        prefs(ctx).edit().putString(KEY_WIDGET, json == null ? "{}" : json).apply();
    }

    public static String getWidgetJson(Context ctx) {
        return prefs(ctx).getString(KEY_WIDGET, "{}");
    }

    public static boolean saveSyncConfigJson(Context ctx, String json) {
        String enc = encrypt(json == null ? "{}" : json);
        if (!enc.isEmpty()) {
            prefs(ctx).edit().putString(KEY_SYNC, enc).apply();
            return true;
        }
        return false;
    }

    public static JSONObject getSyncConfig(Context ctx) {
        try {
            return new JSONObject(decrypt(prefs(ctx).getString(KEY_SYNC, "{}")));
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

    public static synchronized String peekPendingActionsJson(Context ctx) {
        return prefs(ctx).getString(KEY_PENDING_ACTIONS, "[]");
    }

    public static synchronized void ackPendingActions(Context ctx, int count) {
        if (count <= 0) return;
        try {
            JSONArray arr = new JSONArray(prefs(ctx).getString(KEY_PENDING_ACTIONS, "[]"));
            JSONArray rest = new JSONArray();
            for (int i = count; i < arr.length(); i++) {
                rest.put(arr.get(i));
            }
            prefs(ctx).edit().putString(KEY_PENDING_ACTIONS, rest.toString()).apply();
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
