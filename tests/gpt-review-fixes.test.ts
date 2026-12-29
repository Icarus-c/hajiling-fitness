import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { validateBackup } from "../src/core/backup";
import { deloadAdvice } from "../src/core/p2";
import { photoTrashPath } from "../src/core/photos";
import { seedState } from "../src/core/seed";
import type { Session } from "../src/core/types";
import {
  LocalStorageRepository, resetStoredState, saveImportSnapshot,
} from "../src/data/repository";

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

afterEach(() => {
  delete (globalThis as Record<string, unknown>).localStorage;
});

function session(date: string, weight: number): Session {
  return {
    id: Number(date.replaceAll("-", "")), date, name: "全身A", routineId: "a",
    entries: [{
      exId: "bench", name: "杠铃卧推",
      sets: [0, 1, 2].map(() => ({
        weight, reps: 8, rir: 3, warmup: false, done: true, pr: null,
      })),
    }],
  };
}

/** 某周一那周的周一/三/五三场，本地日期拼串（不依赖时区）。 */
function week(monday: string, weight: number): Session[] {
  return [0, 2, 4].map((off) => {
    const d = new Date(`${monday}T00:00:00`);
    d.setDate(d.getDate() + off);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    return session(key, weight);
  });
}

describe("GPT 审查修复回归", () => {
  it("1 保存失败不静默：save/快照/重置都返回失败", () => {
    (globalThis as Record<string, unknown>).localStorage = {
      getItem: () => null,
      setItem: () => { throw new Error("QuotaExceededError"); },
    };
    const repo = new LocalStorageRepository();
    expect(repo.save(seedState())).toBe(false);
    expect(saveImportSnapshot(seedState())).toBe(false);
    expect(resetStoredState().saved).toBe(false);
    // 调用方必须出声/停手，不许假装成功
    const store = read("../src/store.tsx");
    expect(store).toContain("保存失败：设备存储可能已满");
    const io = read("../src/store/useImportExport.ts");
    expect(io).toContain("快照没存上");
    expect(io).toContain("现有数据没动");
  });

  it("2 重置照片进隔离区、快照恢复移回，不直删", () => {
    expect(photoTrashPath("progress-photos/123.jpg"))
      .toBe("progress-photos-trash/123.jpg");
    const io = read("../src/store/useImportExport.ts");
    expect(io).toContain("trashProgressPhotoFile");
    expect(io).toContain("restoreProgressPhotoFile");
    expect(io).not.toContain("deleteProgressPhotoFile");
  });

  it("3 不完整备份 {settings:{}} 导入被拒，内部清洗仍宽容", () => {
    const r = validateBackup({ settings: {} }, { requireComplete: true });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain("备份不完整");
    expect(validateBackup({ settings: {} }).ok).toBe(true);
    const io = read("../src/store/useImportExport.ts");
    expect(io).toContain("requireComplete: true");
  });

  it("4 减载方向：已减载周不重复建议，爬坡周不误断", () => {
    const now = new Date("2026-12-26T10:00:00");
    // 前四周高强度、本周已减载（容量 60%）→ 不再建议减载
    const deloaded = [
      ...week("2026-11-23", 60), ...week("2026-11-30", 60),
      ...week("2026-12-07", 60), ...week("2026-12-14", 60),
      ...week("2026-12-21", 36),
    ];
    expect(deloadAdvice(deloaded, now).shouldDeload).toBe(false);
    // 容量逐周爬坡的四周高强度 → 照常建议减载（旧方向会误断）
    const climbing = [
      ...week("2026-11-30", 30), ...week("2026-12-07", 50),
      ...week("2026-12-14", 80), ...week("2026-12-21", 120),
    ];
    const advice = deloadAdvice(climbing, now);
    expect(advice.shouldDeload).toBe(true);
    expect(advice.hardWeeks).toBe(4);
  });

  it("5 记餐蛋白质提示不重复计数", () => {
    const ledger = read("../src/store/useLedger.ts");
    expect(ledger).not.toContain(") + protein;");
    expect(ledger).toContain("别再加一次");
  });

  it("7 自检脚本路径归一 Windows 分隔符", () => {
    const check = read("../scripts/check.mjs");
    expect(check).toContain("split(sep).join(\"/\")");
    expect(check).toContain("norm(p).includes(\"/core/\")");
  });

  it("8 node_modules 跟踪只警告不阻断发版", () => {
    const check = read("../scripts/check.mjs");
    expect(check).toContain("warnings.push(");
    expect(check).toContain("警告不阻断");
    expect(check).not.toMatch(/problems\.push\([^)]*node_modules/);
  });
});
