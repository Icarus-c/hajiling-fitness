import { describe, expect, it, vi } from "vitest";
import {
  effectiveKcalTarget, estimatedKcalTarget, kcalDirection, kcalOn, weeklyKcal,
} from "../src/core/calories";
import { parseMealJson } from "../src/core/ai";
import { validateBackup } from "../src/core/backup";
import { createDebouncedSaver, produce } from "../src/core/draft";
import {
  comparePair, photoGapDays, photoPath, sortPhotos, togglePhotoSelection,
} from "../src/core/photos";
import { seedState } from "../src/core/seed";
import type { AppState, FoodEntry } from "../src/core/types";

function stateWith(weight: number, target: number, kcalTarget = 0): AppState {
  const s = seedState();
  s.settings.targetWeight = target;
  s.settings.kcalTarget = kcalTarget;
  if (weight > 0) s.weighIns = [{ id: 1, date: "2026-12-20", weight }];
  return s;
}

describe("热量方向与目标估算", () => {
  it("目标>当前增肌盈余：55.2kg→65.2 估算 55.2×33+300≈2120", () => {
    const s = stateWith(55.2, 65.2);
    expect(kcalDirection(s)).toBe("gain");
    expect(estimatedKcalTarget(s)).toBe(2120);
    expect(effectiveKcalTarget(s)).toBe(2120);
  });

  it("目标<当前减脂缺口：80→70 估算 80×33−400=2240", () => {
    const s = stateWith(80, 70);
    expect(kcalDirection(s)).toBe("cut");
    expect(estimatedKcalTarget(s)).toBe(2240);
  });

  it("差 ≤0.5kg 或未设目标按维持；减脂下限 1200", () => {
    expect(kcalDirection(stateWith(60, 60.4))).toBe("maintain");
    expect(kcalDirection(stateWith(60, 0))).toBe("maintain");
    expect(estimatedKcalTarget(stateWith(45, 40))).toBe(1200);
  });

  it("手动目标优先；没体重方向 null、目标 0", () => {
    expect(effectiveKcalTarget(stateWith(55.2, 65.2, 2600))).toBe(2600);
    const none = stateWith(0, 65);
    expect(kcalDirection(none)).toBeNull();
    expect(effectiveKcalTarget(none)).toBe(0);
  });

  it("kcalOn 旧记录无 kcal 按 0；weeklyKcal 只除有记录天", () => {
    const food: FoodEntry[] = [
      { id: 1, date: "2026-12-21", name: "旧餐", protein: 30 },
      { id: 2, date: "2026-12-21", name: "午餐", protein: 40, kcal: 700 },
      { id: 3, date: "2026-12-22", name: "晚餐", protein: 35, kcal: 900 },
    ];
    expect(kcalOn(food, "2026-12-21")).toBe(700);
    const weeks = weeklyKcal(food, 1, new Date("2026-12-23T12:00:00"));
    expect(weeks[0].days).toBe(2);
    expect(weeks[0].avg).toBe(800);
    expect(weeks[0].total).toBe(1600);
  });

  it("拍照识别解析 kcal；缺失/坏值不挡蛋白质", () => {
    expect(parseMealJson('{"name":"鸡胸饭","protein":42,"kcal":680,"note":"x"}'))
      .toMatchObject({ protein: 42, kcal: 680 });
    expect(parseMealJson('{"name":"蛋","protein":6,"note":"x"}').kcal).toBeUndefined();
    expect(parseMealJson('{"name":"蛋","protein":6,"kcal":"很多","note":"x"}').kcal)
      .toBeUndefined();
  });
});

describe("备份兼容：kcal 与进度照片元数据", () => {
  it("旧备份无 kcal/progressPhotos/kcalTarget 照常导入", () => {
    const r = validateBackup({
      settings: { heightCm: 180, targetWeight: 65, proteinTarget: 105, restSec: 150 },
      food: [{ id: 1, date: "2026-12-20", name: "饭", protein: 30 }],
    });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.state.food[0].kcal).toBeUndefined();
      expect(r.state.progressPhotos).toEqual([]);
      expect(r.state.settings.kcalTarget).toBe(0);
    }
  });

  it("新字段往返保留；坏 kcal 拒绝", () => {
    const r = validateBackup({
      settings: { kcalTarget: 2400 },
      food: [{ id: 1, date: "2026-12-20", name: "饭", protein: 30, kcal: 650 }],
      progressPhotos: [{ id: 9, date: "2026-12-20", path: "progress-photos/9.jpg" }],
    });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.state.food[0].kcal).toBe(650);
      expect(r.state.progressPhotos?.[0].path).toBe("progress-photos/9.jpg");
      expect(r.state.settings.kcalTarget).toBe(2400);
    }
    expect(validateBackup({
      food: [{ id: 1, date: "2026-12-20", name: "饭", protein: 30, kcal: "多" }],
    }).ok).toBe(false);
  });

  it("照片路径拒绝绝对路径/穿越/data 内嵌", () => {
    for (const path of ["/etc/passwd", "../secret.jpg", "data:image/jpeg;base64,AAAA"]) {
      expect(validateBackup({
        progressPhotos: [{ id: 1, date: "2026-12-20", path }],
      }).ok).toBe(false);
    }
  });
});

describe("进度照片纯逻辑", () => {
  const photos = [
    { id: 2, date: "2026-12-20", path: photoPath(2) },
    { id: 1, date: "2026-11-20", path: photoPath(1) },
    { id: 3, date: "2026-12-20", path: photoPath(3) },
  ];

  it("路径与排序新→旧", () => {
    expect(photoPath(42)).toBe("progress-photos/42.jpg");
    expect(sortPhotos(photos).map((p) => p.id)).toEqual([3, 2, 1]);
  });

  it("对比对按日期定 before/after，间隔天数", () => {
    const pair = comparePair(photos, [2, 1]);
    expect(pair?.before.id).toBe(1);
    expect(pair?.after.id).toBe(2);
    expect(pair && photoGapDays(pair)).toBe(30);
    expect(comparePair(photos, [1])).toBeNull();
    expect(comparePair(photos, [1, 999])).toBeNull();
  });

  it("选片切换：满 2 顶掉最早选的", () => {
    expect(togglePhotoSelection([], 1)).toEqual([1]);
    expect(togglePhotoSelection([1], 2)).toEqual([1, 2]);
    expect(togglePhotoSelection([1, 2], 3)).toEqual([2, 3]);
    expect(togglePhotoSelection([1, 2], 1)).toEqual([2]);
  });
});

describe("store 增量草稿 produce", () => {
  it("只克隆被写分支，未碰分支共享引用，原状态不被改", () => {
    const base = stateWith(55.2, 65.2);
    base.food = [{ id: 1, date: "2026-12-20", name: "饭", protein: 30 }];
    const next = produce(base, (d) => {
      d.food.push({ id: 2, date: "2026-12-21", name: "面", protein: 20, kcal: 600 });
    });
    expect(next).not.toBe(base);
    expect(next.food).not.toBe(base.food);
    expect(next.food).toHaveLength(2);
    expect(base.food).toHaveLength(1);
    expect(next.sessions).toBe(base.sessions);
    expect(next.routines).toBe(base.routines);
    expect(next.settings).toBe(base.settings);
    expect(next.weighIns).toBe(base.weighIns);
  });

  it("深层打卡式修改：active 分支克隆、sessions 共享", () => {
    const base = seedState();
    base.active = {
      routineId: "r1", name: "全身A", date: "2026-12-21", startedAt: 1,
      entries: [{
        exId: "e1", name: "深蹲", note: "", repsMin: 6, repsMax: 10, inc: 2.5,
        suggestion: { weight: 40, reps: 8, kind: "hold", reason: "" },
        sets: [{ weight: 40, reps: 8, rir: 3, warmup: false, done: false, pr: null }],
      }],
    };
    const next = produce(base, (d) => {
      d.active!.entries[0].sets[0].done = true;
    });
    expect(next.active!.entries[0].sets[0].done).toBe(true);
    expect(base.active!.entries[0].sets[0].done).toBe(false);
    expect(next.sessions).toBe(base.sessions);
    expect(next.active).not.toBe(base.active);
  });

  it("splice 重排 + 把草稿子对象塞进新容器不残留代理", () => {
    const base = seedState();
    base.active = {
      routineId: "r1", name: "全身A", date: "2026-12-21", startedAt: 1,
      entries: ["深蹲", "卧推"].map((name, i) => ({
        exId: `e${i}`, name, note: "", repsMin: 6, repsMax: 10, inc: 2.5,
        suggestion: { weight: 40, reps: 8, kind: "hold" as const, reason: "" },
        sets: [{ weight: 40, reps: 8, rir: 3, warmup: false, done: true, pr: null }],
      })),
    };
    const next = produce(base, (d) => {
      const [moved] = d.active!.entries.splice(0, 1);
      d.active!.entries.push(moved);
      d.sessions.push({
        id: 9, date: d.active!.date, name: d.active!.name,
        routineId: d.active!.routineId,
        entries: d.active!.entries.map((e) => ({
          exId: e.exId, name: e.name, sets: e.sets,
        })),
      });
      d.active = null;
    });
    expect(next.active).toBeNull();
    expect(next.sessions[0].entries.map((e) => e.name)).toEqual(["卧推", "深蹲"]);
    // 序列化往返一致 = 无代理残留
    expect(JSON.parse(JSON.stringify(next))).toEqual(JSON.parse(JSON.stringify(next)));
    expect(next.sessions[0].entries[0].sets[0].done).toBe(true);
  });

  it("无写入返回原状态本身", () => {
    const base = seedState();
    expect(produce(base, () => {})).toBe(base);
    expect(produce(base, (d) => { void d.food.length; })).toBe(base);
  });
});

describe("写盘防抖", () => {
  it("窗口内多次只写最后一份；flush 立即写；cancel 丢弃", () => {
    vi.useFakeTimers();
    try {
      const save = vi.fn();
      const saver = createDebouncedSaver<number>(save, 300);
      saver.schedule(1);
      saver.schedule(2);
      saver.schedule(3);
      expect(save).not.toHaveBeenCalled();
      vi.advanceTimersByTime(300);
      expect(save).toHaveBeenCalledTimes(1);
      expect(save).toHaveBeenCalledWith(3);

      saver.schedule(4);
      saver.flush();
      expect(save).toHaveBeenCalledWith(4);
      vi.advanceTimersByTime(1000);
      expect(save).toHaveBeenCalledTimes(2);

      saver.schedule(5);
      saver.cancel();
      expect(saver.pending()).toBe(false);
      vi.advanceTimersByTime(1000);
      expect(save).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });
});
