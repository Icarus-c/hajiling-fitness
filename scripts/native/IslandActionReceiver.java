package com.hajiling.fitness;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;

import org.json.JSONArray;
import org.json.JSONObject;

/**
 * 灵动岛/通知操作按钮点击接收器。
 * 点击动作写入 SharedPreferences 队列（commit 同步落盘），JS 启动/
 * 回前台/收到插件事件时经 IslandPlugin.consumeActions 取走执行；
 * 同 id 已在队列里则不重复入队（连点同一条通知只算一次）。
 */
public class IslandActionReceiver extends BroadcastReceiver {
    public static final String ACTION = "com.hajiling.fitness.ISLAND_ACTION";
    static final String PREFS_NAME = "island_actions";
    static final String QUEUE_KEY = "queue";
    private static final int MAX_QUEUE = 20;

    @Override
    public void onReceive(Context context, Intent intent) {
        try {
            String kind = intent.getStringExtra("kind");
            String id = intent.getStringExtra("id");
            if (kind == null || id == null) return;
            long workoutStartedAt = intent.getLongExtra("workoutStartedAt", 0L);
            enqueue(context, id, kind, workoutStartedAt);
            IslandPlugin plugin = IslandPlugin.instance;
            if (plugin != null) plugin.emitAction(id, kind);
        } catch (Exception ignored) {
            // 接收器里绝不崩：丢一次点击好过崩进程
        }
    }

    private static synchronized void enqueue(Context context, String id,
            String kind, long workoutStartedAt) throws Exception {
        SharedPreferences prefs =
            context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        JSONArray queue = readQueue(prefs);
        for (int i = 0; i < queue.length(); i++) {
            if (id.equals(queue.optJSONObject(i) != null
                    ? queue.optJSONObject(i).optString("id") : null)) {
                return; // 同 id 已排队，连点只算一次
            }
        }
        queue.put(new JSONObject()
            .put("id", id)
            .put("kind", kind)
            .put("workoutStartedAt", workoutStartedAt)
            .put("ts", System.currentTimeMillis()));
        while (queue.length() > MAX_QUEUE) queue.remove(0);
        prefs.edit().putString(QUEUE_KEY, queue.toString()).commit();
    }

    /** 取走全部队列并清空（JS 消费入口）。 */
    static synchronized JSONArray drainQueue(Context context) {
        SharedPreferences prefs =
            context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        JSONArray queue = readQueue(prefs);
        prefs.edit().remove(QUEUE_KEY).commit();
        return queue;
    }

    private static JSONArray readQueue(SharedPreferences prefs) {
        try {
            String raw = prefs.getString(QUEUE_KEY, null);
            return raw == null ? new JSONArray() : new JSONArray(raw);
        } catch (Exception e) {
            return new JSONArray();
        }
    }
}
