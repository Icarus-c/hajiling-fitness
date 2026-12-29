import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  CORRUPT_KEY, LocalStorageRepository, clearCorruptBackup,
  hasCorruptBackup, rawStoredState,
} from "../src/data/repository";
import { seedState } from "../src/core/seed";
import { isNewerVersion } from "../src/core/update";
import { weightProgress } from "../src/core/goal";
import { alternativesFor } from "../src/core/p2";
import { plannedCounts, doneCounts, resolveMuscle } from "../src/core/muscle";
import { prList } from "../src/core/stats";
import { validateBackup } from "../src/core/backup";
import {
  applyToggleSet, recomputeSetPR, replaceActiveEntry, sessionFromActive,
} from "../src/core/workoutMachine";
import type {
  ActiveEntry, ActiveWorkout, Routine, Session,
} from "../src/core/types";

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

function mockStorage() {
  const map = new Map<string, string>();
  (globalThis as Record<string, unknown>).localStorage = {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => { map.set(k, v); },
    removeItem: (k: string) => { map.delete(k); },
  };
  return map;
}

describe("P0-1 损坏账本隔离", () => {
  let map: Map<string, string>;
  beforeEach(() => { map = mockStorage(); clearCorruptBackup(); });
  afterEach(() => { delete (globalThis as Record<string, unknown>).localStorage; });

  it("截断 JSON 进隔离区，后续保存仍可导出原文", () => {
    map.set("hajiling-fitness-v1", '{"sessions": [broken');
    const repo = new LocalStorageRepository();
    repo.load();
    expect(map.get(CORRUPT_KEY)).toContain("broken");
    expect(hasCorruptBackup()).toBe(true);
    repo.save(seedState()); // 新账本覆盖主键
    expect(rawStoredState()).toContain("broken"); // 优先隔离原文
  });

  it("单字段结构损坏逐条修复不整本隔离；有记录被剔才隔离原文", () => {
    map.set("hajiling-fitness-v1", '{"food":null,"marker":"MY_OLD_DATA"}');
    const repo = new LocalStorageRepository();
    const loaded = repo.load();
    expect(loaded.food).toEqual([]);
    expect(hasCorruptBackup()).toBe(false);
    // 日期坏的单条被剔时隔离原文留抢救，且不被新账本遮住
    map.set("hajiling-fitness-v1",
      '{"food":[{"id":1,"date":"","name":"x","protein":10}],"marker":"MY_OLD_DATA"}');
    repo.load();
    repo.save(seedState());
    expect(rawStoredState()).toContain("MY_OLD_DATA");
    clearCorruptBackup();
    expect(hasCorruptBackup()).toBe(false);
    expect(rawStoredState()).not.toContain("MY_OLD_DATA");
  });

  it("已有隔离原文不被第二次损坏覆盖", () => {
    map.set(CORRUPT_KEY, "FIRST");
    map.set("hajiling-fitness-v1", "{bad");
    new LocalStorageRepository().load();
    expect(map.get(CORRUPT_KEY)).toBe("FIRST");
  });

  it("设置页有损坏账本导出/清除入口", () => {
    const s = read("src/pages/Settings.tsx");
    expect(s).toContain("导出损坏账本原文");
    expect(s).toContain("hasCorruptBackup");
  });
});

describe("P0-2/3 发版防护与 versionCode 更新判断", () => {
  it("workflow push main 升版自动发版：无 tag 触发、未升版跳过、同版覆盖资产", () => {
    const y = read(".github/workflows/build-apk.yml");
    // 触发：push main + 手动，不再靠手动打 tag
    expect(y).toContain("branches: [main]");
    expect(y).toContain("workflow_dispatch:");
    expect(y).not.toContain('tags: ["v*"]');
    expect(y).not.toContain("startsWith(github.ref, 'refs/tags/v')");
    // 只在 main 且签名包才发
    expect(y).toContain("github.ref == 'refs/heads/main'");
    expect(y).toContain("steps.signing.outputs.signed == 'true'");
    // 升版判定：与推送前 version.json 对比 version/versionCode；手动运行强制发
    expect(y).toContain("github.event.before");
    expect(y).toContain('OLD_VERSION');
    expect(y).toContain('OLD_CODE');
    expect(y).toContain('EVENT_NAME" = "workflow_dispatch"');
    // 未升版且同版 Release 已有 APK → 跳过，日常 push 不覆盖正式包
    expect(y).toContain('BUMPED" != "true"');
    expect(y).toContain('HAS_APK" = "true"');
    // 发版：不存在则 create（自动建 tag），已存在则 --clobber 覆盖资产
    expect(y).toContain("gh release view");
    expect(y).toContain("gh release create");
    expect(y).toContain('--target "$GITHUB_SHA"');
    expect(y).toContain("gh release upload");
    expect(y).toContain("--clobber");
    expect(y).toContain("concurrency:");
    expect(y).toContain("SHA256SUMS.txt");
    expect(y).toContain("npm run check");
  });

  it("apply 脚本从 version.json 读版本（单一源）", () => {
    const py = read("scripts/apply-android-config.py");
    expect(py).toContain('pathlib.Path("version.json")');
    expect(py).not.toContain('"versionCode 19"');
  });

  const info = (version: string, versionCode: number) => ({
    version, versionCode, notes: "", apkUrl: "https://example.com/a.apk",
  });
  it("同版本 versionCode 更大算新版；版本高但 code 不大不提示", () => {
    expect(isNewerVersion(info("0.7.3", 20), "0.7.3", 19)).toBe(true);
    expect(isNewerVersion(info("0.7.4", 19), "0.7.3", 19)).toBe(false);
    expect(isNewerVersion(info("0.7.4", 20), "0.7.3", 19)).toBe(true);
    expect(isNewerVersion(info("0.7.3", 19), "0.7.3", 19)).toBe(false);
  });
  it("远端无 versionCode 时回退比 version", () => {
    expect(isNewerVersion(info("0.7.4", 0), "0.7.3", 19)).toBe(true);
    expect(isNewerVersion(info("0.7.3", 0), "0.7.3", 19)).toBe(false);
  });
});

describe("P0-4 减脂体重进度", () => {
  it("减脂 85→80→目标60：还差20、未达标、进度20%", () => {
    const r = weightProgress({ current: 80, target: 60, start: 85, goal: "lose" });
    expect(r).toEqual({ gapKg: 20, reached: false, pct: 20 });
  });
  it("增肌 55→60→目标65：还差5、进度50%", () => {
    expect(weightProgress({ current: 60, target: 65, start: 55, goal: "gain" }))
      .toEqual({ gapKg: 5, reached: false, pct: 50 });
  });
  it("达标按方向：减脂到60达标、增肌未到不达标、维持±0.5内达标", () => {
    expect(weightProgress({ current: 59.5, target: 60, start: 85, goal: "lose" }).reached).toBe(true);
    expect(weightProgress({ current: 64, target: 65, start: 55, goal: "gain" }).reached).toBe(false);
    expect(weightProgress({ current: 60.4, target: 60, goal: "maintain" }).reached).toBe(true);
    expect(weightProgress({ current: 62, target: 60, goal: "maintain" }).reached).toBe(false);
  });
  it("无体重/无目标不崩", () => {
    expect(weightProgress({ current: 0, target: 60 }).gapKg).toBeNull();
    expect(weightProgress({ current: 80, target: 0 }).pct).toBe(0);
  });
});

describe("P0-5 训练页 CSS 类名冲突与小屏", () => {
  it("设置页 setrow 已限定作用域，训练页显式 grid、chip 可换行", () => {
    const s04 = read("src/styles/04-dark-masthead-settings.css");
    expect(s04).toContain(".setsec .setrow{display:flex");
    expect(s04).not.toMatch(/^\.setrow\{display:flex/m);
    const s05 = read("src/styles/05-train-screen-splash.css");
    expect(s05).toContain(".trainpage .setrow{display:grid");
    expect(s05).toContain(".trainpage .chiprow{flex:none;margin-top:7px;flex-wrap:wrap}");
    expect(s05).toContain("@media (max-width:400px)");
    expect(s05).toContain("@media (max-height:700px)");
  });
  it("下层卡片不再渲染竖排 nextlabel", () => {
    expect(read("src/pages/Train.tsx")).not.toContain("nextlabel");
  });
});

const set = (weight: number, reps: number, done = true) => ({
  weight, reps, rir: 2, warmup: false, done, pr: null,
});
const session = (id: number, date: string, entries: Session["entries"]): Session => ({
  id, date, name: "练", routineId: "r1", entries,
});
const activeEntry = (over: Partial<ActiveEntry> = {}): ActiveEntry => ({
  exId: "tpl-杠铃卧推", name: "杠铃卧推", note: "", muscle: "chest",
  repsMin: 6, repsMax: 10, inc: 2.5,
  suggestion: { weight: 60, reps: 8, kind: "hold", reason: "" },
  sets: [set(60, 8), set(60, 8, false), set(60, 8, false)],
  ...over,
});

describe("P0-6 换动作 / PR / 肌群口径", () => {
  it("替代动作带稳定 exId（目录 lib-、自定义用其 id）", () => {
    const alts = alternativesFor("杠铃卧推", [
      { id: "custom-1", name: "我的推胸", muscle: "chest", equipment: "器械" },
    ]);
    expect(alts.length).toBeGreaterThan(0);
    expect(alts.every((a) => a.exId.length > 0)).toBe(true);
    expect(alts.find((a) => a.custom)?.exId).toBe("custom-1");
  });

  it("换动作保留已打卡组在原段，新动作只补剩余组并聚焦", () => {
    const old = activeEntry();
    const fresh = activeEntry({
      exId: "lib-哑铃卧推", name: "哑铃卧推",
      sets: [set(30, 8, false), set(30, 8, false), set(30, 8, false)],
    });
    const r = replaceActiveEntry([old], 0, fresh);
    expect(r.entries).toHaveLength(2);
    expect(r.entries[0].name).toBe("杠铃卧推");
    expect(r.entries[0].sets).toHaveLength(1);
    expect(r.entries[0].sets[0].done).toBe(true);
    expect(r.entries[1].name).toBe("哑铃卧推");
    expect(r.entries[1].sets).toHaveLength(2); // 3 计划 - 1 已练
    expect(r.focusIndex).toBe(1);
  });

  it("没打卡直接原地换", () => {
    const old = activeEntry({ sets: [set(60, 8, false)] });
    const r = replaceActiveEntry([old], 0, activeEntry({ name: "哑铃卧推" }));
    expect(r.entries).toHaveLength(1);
    expect(r.focusIndex).toBe(0);
  });

  it("换进来的动作（不在计划里）也能判 PR", () => {
    const hist = [session(1, "2026-12-20", [
      { exId: "lib-哑铃卧推", name: "哑铃卧推", muscle: "chest", sets: [set(30, 8)] },
    ])];
    const entry = activeEntry({
      exId: "lib-哑铃卧推", name: "哑铃卧推",
      sets: [set(999, 8, false)],
    });
    const active: ActiveWorkout = {
      routineId: "r1", name: "推", date: "2026-12-28", startedAt: 1, entries: [entry],
    };
    const routines: Routine[] = [{
      id: "r1", name: "推", weekday: 1, letter: "A",
      exercises: [{
        exId: "tpl-杠铃卧推", name: "杠铃卧推", sets: 3, reps: 8,
        repsMin: 6, repsMax: 10, inc: 2.5, startWeight: 20, note: "",
      }],
    }];
    const out = applyToggleSet(active, routines, hist, 0, 0);
    expect(out.prMsg).toContain("新纪录");
    expect(entry.sets[0].pr).not.toBeNull();
  });

  it("改重量后 PR 重算：降到历史以下徽章消失", () => {
    const hist = [session(1, "2026-12-20", [
      { exId: "a", name: "卧推", sets: [set(100, 5)] },
    ])];
    const e = { exId: "a", name: "卧推" };
    expect(recomputeSetPR(e, set(110, 5), hist)).not.toBeNull();
    expect(recomputeSetPR(e, set(80, 5), hist)).toBeNull();
  });

  it("肌群读真实字段优先于名称猜测（计划与已完成）", () => {
    expect(resolveMuscle({ name: "核心抗旋推举", muscle: "abs" })).toBe("abs");
    const routines: Routine[] = [{
      id: "r", name: "x", weekday: 1, letter: "A",
      exercises: [{
        exId: "c1", name: "核心抗旋推举", sets: 3, reps: 10, repsMin: 8,
        repsMax: 12, inc: 2.5, startWeight: 10, note: "", muscle: "abs",
      }],
    }];
    const planned = plannedCounts(routines);
    expect(planned.abs).toBe(3);
    expect(planned.frontDelt).toBe(0);
    const done = doneCounts([session(1, "2026-12-28", [
      { exId: "c1", name: "核心抗旋推举", muscle: "abs", sets: [set(10, 10)] },
    ])], { start: "2026-12-28", end: "2027-01-03" });
    expect(done.abs).toBe(1);
  });

  it("PR 榜按 exId 聚合：改名不分裂，显示最新名", () => {
    const prs = prList([
      session(1, "2026-12-20", [{ exId: "a", name: "卧推", sets: [set(80, 5)] }]),
      session(2, "2026-12-27", [{ exId: "a", name: "杠铃卧推（改名）", sets: [set(90, 5)] }]),
    ]);
    expect(prs).toHaveLength(1);
    expect(prs[0].name).toBe("杠铃卧推（改名）");
    expect(prs[0].maxWeight).toBe(90);
  });

  it("结算与备份往返保留 muscle/note", () => {
    const active: ActiveWorkout = {
      routineId: "r1", name: "推", date: "2026-12-28", startedAt: 1,
      entries: [activeEntry({ note: "座位第 4 格" })],
    };
    const s = sessionFromActive(active, 9);
    expect(s.entries[0].muscle).toBe("chest");
    expect(s.entries[0].note).toBe("座位第 4 格");
    const checked = validateBackup({ ...seedState(), sessions: [s] });
    expect(checked.ok).toBe(true);
    if (checked.ok) {
      expect(checked.state.sessions[0].entries[0].muscle).toBe("chest");
      expect(checked.state.sessions[0].entries[0].note).toBe("座位第 4 格");
    }
  });
});

describe("P0-7 备份照片提示与导出落盘确认", () => {
  it("导出走 exportTextFile，确认落盘才清提醒，文案明示照片不含", () => {
    const src = read("src/store/useImportExport.ts");
    expect(src).toContain("exportTextFile");
    expect(src).toContain("r.confirmed");
    expect(src).toContain("进度照片");
    expect(src).toContain("不随 JSON");
    const native = read("src/native/exportFile.ts");
    expect(native).toContain("Directory.Documents");
    expect(native).toContain("Filesystem.stat");
  });
  it("README 不再声称完整备份含照片", () => {
    const md = read("README.md");
    expect(md).toContain("不含进度照片文件");
    expect(md).not.toContain("导出备份为完整 JSON");
  });
});
