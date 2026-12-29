import { describe, expect, it } from "vitest";
import {
  backupVersionInfo, formatRepairReport, getLastRepairReport,
  isStrictPhotoPath, loadLocalStateLoose, sanitizeStateForWrite, validateBackup,
} from "../src/core/backup";
import {
  encryptBackupText, decryptBackupText, validateEncryptedEnvelope,
  looksLikeEncryptedBackup,
  MAX_CIPHERTEXT_B64_CHARS,
} from "../src/core/backupCrypto";
import { APP_VERSION, seedState } from "../src/core/seed";
import type { AppState } from "../src/core/types";

function base(): AppState {
  const s = seedState();
  s.routines = [{
    id: "a", name: "全身A", weekday: 1, letter: "A",
    exercises: [{
      exId: "0043", name: "杠铃深蹲", sets: 3, reps: 8,
      repsMin: 6, repsMax: 10, inc: 2.5, startWeight: 40, note: "",
    }],
  }];
  return s;
}

describe("P1-01/P2-01 照片路径严格 + id/path 唯一", () => {
  it("只认 progress-photos/{id}.jpg 且路径 id 与字段一致", () => {
    expect(isStrictPhotoPath("progress-photos/123.jpg")).toBe(true);
    for (const bad of [
      "progress-photos/0123.jpg", "progress-photos/0.jpg", "progress-photos/-1.jpg",
      "progress-photos/1.png", "progress-photos/sub/1.jpg", "other/1.jpg",
      "../progress-photos/1.jpg", "/progress-photos/1.jpg",
      "progress-photos/1.jpg ", "data:image/jpeg;base64,xx",
    ]) {
      expect(isStrictPhotoPath(bad), bad).toBe(false);
      const s = base();
      s.progressPhotos = [{ id: 1, date: "2026-12-20", path: bad }];
      expect(validateBackup(s).ok, bad).toBe(false);
    }
    const mismatch = base();
    mismatch.progressPhotos = [{ id: 2, date: "2026-12-20", path: "progress-photos/1.jpg" }];
    const r = validateBackup(mismatch);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain("不一致");
  });

  it("重复照片保留第一张，报告逐条记录；宽容加载剔坏路径不整本丢", () => {
    const s = base();
    s.progressPhotos = [
      { id: 9, date: "2026-12-20", path: "progress-photos/9.jpg" },
      { id: 9, date: "2026-12-21", path: "progress-photos/9.jpg" },
      { id: 10, date: "2026-12-22", path: "progress-photos/10.jpg" },
    ];
    const r = validateBackup(s);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.state.progressPhotos?.map((p) => p.id)).toEqual([9, 10]);
      expect(r.repairs.some((x) => x.kind === "dropped" && x.path === "progressPhotos[1]")).toBe(true);
    }
    const loose = loadLocalStateLoose({
      ...base(),
      progressPhotos: [
        { id: 1, date: "2026-12-20", path: "../../etc/1.jpg" },
        { id: 2, date: "2026-12-20", path: "progress-photos/2.jpg" },
      ],
    });
    expect(loose.state.progressPhotos?.map((p) => p.id)).toEqual([2]);
    expect(loose.report.some((x) => x.kind === "dropped" && x.path === "progressPhotos[0]")).toBe(true);
  });
});

describe("P2-02 业务 id 唯一正整数/字符串去重重分配", () => {
  it("数字 id 重复/负数/小数/字符串重分配且唯一，合法 id 不动", () => {
    const s = base();
    s.food = [
      { id: 5, date: "2026-12-20", name: "a", protein: 10 },
      { id: 5, date: "2026-12-20", name: "b", protein: 10 },
      { id: -3, date: "2026-12-20", name: "c", protein: 10 },
      { id: 1.5, date: "2026-12-20", name: "d", protein: 10 },
      { id: "7" as unknown as number, date: "2026-12-20", name: "e", protein: 10 },
      { id: 0, date: "2026-12-20", name: "f", protein: 10 },
    ];
    s.sessions = [
      { id: 1, date: "2026-12-20", name: "A", routineId: "a", entries: [] },
      { id: 1, date: "2026-12-21", name: "A", routineId: "a", entries: [] },
    ];
    const r = validateBackup(s);
    expect(r.ok).toBe(true);
    if (r.ok) {
      const ids = r.state.food.map((f) => f.id);
      expect(new Set(ids).size).toBe(ids.length);
      expect(ids.every((id) => Number.isSafeInteger(id) && id > 0)).toBe(true);
      expect(ids[0]).toBe(5);
      expect(new Set(r.state.sessions.map((x) => x.id)).size).toBe(2);
      expect(r.repairs.filter((x) => x.kind === "reassigned").length).toBeGreaterThanOrEqual(6);
      // 归一化幂等：再清洗一次 id 不再变、无新修复
      const again = validateBackup(r.state);
      expect(again.ok && again.repairs).toEqual([]);
    }
  });

  it("字符串 id（routine/custom/同计划 exId）重复加后缀重分配", () => {
    const s = base();
    s.routines = [
      { id: "a", name: "A", weekday: 1, letter: "A", exercises: [
        { exId: "x", name: "深蹲", sets: 3, reps: 8, repsMin: 6, repsMax: 10, inc: 2.5, startWeight: 40, note: "" },
        { exId: "x", name: "卧推", sets: 3, reps: 8, repsMin: 6, repsMax: 10, inc: 2.5, startWeight: 40, note: "" },
      ] },
      { id: "a", name: "B", weekday: 3, letter: "B", exercises: [
        { exId: "x", name: "深蹲", sets: 3, reps: 8, repsMin: 6, repsMax: 10, inc: 2.5, startWeight: 40, note: "" },
      ] },
    ];
    s.customExercises = [
      { id: "custom-1", name: "甲", muscle: "chest", equipment: "自定义" },
      { id: "custom-1", name: "乙", muscle: "back", equipment: "自定义" },
    ];
    const r = validateBackup(s);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.state.routines.map((x) => x.id)).toEqual(["a", "a-2"]);
      // 同计划内 exId 去重，跨计划同 exId 合法保留
      expect(r.state.routines[0].exercises.map((e) => e.exId)).toEqual(["x", "x-2"]);
      expect(r.state.routines[1].exercises[0].exId).toBe("x");
      expect(r.state.customExercises?.map((e) => e.id)).toEqual(["custom-1", "custom-1-2"]);
    }
  });
});

describe("P2-03 新版备份版本提示", () => {
  it("新版给出警告与 newerThanApp，旧版/缺失/同版不警告，无法识别警告", () => {
    const newer = validateBackup({ ...base(), version: "99.0.0" });
    expect(newer.ok).toBe(true);
    if (newer.ok) {
      expect(newer.version.newerThanApp).toBe(true);
      expect(newer.warnings[0]).toContain("99.0.0");
      expect(newer.warnings[0]).toContain(APP_VERSION);
    }
    for (const v of ["0.1.0", APP_VERSION, undefined]) {
      const r = validateBackup({ ...base(), version: v });
      expect(r.ok && r.version.newerThanApp).toBe(false);
      expect(r.ok && r.warnings).toEqual([]);
    }
    const weird = validateBackup({ ...base(), version: "beta-x" });
    expect(weird.ok && weird.warnings[0]).toContain("无法识别");
    expect(validateBackup({ ...base(), version: 123 }).ok).toBe(false);
    expect(backupVersionInfo({ version: "v99.1.2" }).newerThanApp).toBe(true);
    // 本地宽容加载新版账本不拒绝，报告里提醒
    const loose = loadLocalStateLoose({ ...base(), version: "99.0.0" });
    expect(loose.ok).toBe(true);
    expect(loose.report.some((x) => x.kind === "warning" && x.path === "version")).toBe(true);
  });
});

describe("P2-04 体重/围度同日去重合并", () => {
  it("体重同日留最后一条，围度同日逐字段合并", () => {
    const s = base();
    s.weighIns = [
      { id: 1, date: "2026-12-20", weight: 55 },
      { id: 2, date: "2026-12-21", weight: 56 },
      { id: 3, date: "2026-12-20", weight: 55.5 },
    ];
    s.measurements = [
      { id: 1, date: "2026-12-20", waist: 70, arm: 28 },
      { id: 2, date: "2026-12-20", waist: 71, chest: 90 },
    ];
    const r = validateBackup(s);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.state.weighIns).toEqual([
        { id: 3, date: "2026-12-20", weight: 55.5 },
        { id: 2, date: "2026-12-21", weight: 56 },
      ]);
      expect(r.state.measurements).toEqual([
        { id: 1, date: "2026-12-20", waist: 71, arm: 28, chest: 90 },
      ]);
      expect(r.repairs.filter((x) => x.kind === "merged")).toHaveLength(2);
    }
    // 落盘清洗同口径
    const cleaned = sanitizeStateForWrite(s);
    expect(cleaned.weighIns).toHaveLength(2);
    expect(cleaned.measurements?.[0]).toMatchObject({ waist: 71, arm: 28, chest: 90 });
  });
});

describe("P2-06 自动修复逐条报告", () => {
  it("宽容修复报告含位置与人话，干净账本报告为空且不冲掉上次报告", () => {
    const dirty = base();
    dirty.food = [
      { id: 1, date: "2026-12-20", name: "大餐", protein: 3500 },
      { id: 2, date: "坏日期", name: "x", protein: 10 },
    ];
    const loose = loadLocalStateLoose(dirty);
    const lines = formatRepairReport(loose.report);
    expect(lines.some((l) => l.includes("food[0].protein") && l.includes("3500"))).toBe(true);
    expect(lines.some((l) => l.includes("[剔除] food[1]"))).toBe(true);
    expect(getLastRepairReport()).toEqual(loose.report);
    // 落盘清洗不记录报告（每次保存不能把启动报告冲掉）
    sanitizeStateForWrite(base());
    expect(getLastRepairReport()).toEqual(loose.report);
    const clean = loadLocalStateLoose(base(), { recordReport: false });
    expect(clean.report).toEqual([]);
    expect(clean.fixedCount).toBe(0);
    expect(clean.droppedCount).toBe(0);
  });
});

describe("P2-05 加密备份大小与信封校验", () => {
  it("正常信封往返；畸形信封逐项拒绝", async () => {
    const env = await encryptBackupText('{"hello":1}', "secret123");
    expect(validateEncryptedEnvelope(env).ok).toBe(true);
    expect(validateEncryptedEnvelope(env).ok).toBe(true);
    await expect(decryptBackupText(env, "secret123")).resolves.toBe('{"hello":1}');

    const bad: [unknown, string][] = [
      [{ ...env, version: 2 }, "新版格式"],
      [{ ...env, version: "1" }, "版本不对"],
      [{ ...env, kdf: "scrypt" }, "派生方式"],
      [{ ...env, iterations: 9_999_999 }, "迭代次数"],
      [{ ...env, iterations: 100 }, "迭代次数"],
      [{ ...env, iterations: 210000.5 }, "迭代次数"],
      [{ ...env, salt: "!!!not-b64!!!" }, "盐"],
      [{ ...env, salt: btoa("short") }, "盐"],
      [{ ...env, iv: btoa("x") }, "IV"],
      [{ ...env, ciphertext: "" }, "没有密文"],
      [{ ...env, ciphertext: "abc" }, "密文损坏"],
      [{ ...env, ciphertext: "A".repeat(MAX_CIPHERTEXT_B64_CHARS + 4) }, "太大"],
      [{ ...env, createdAt: "不是日期" }, "创建时间"],
      [{ routines: [] }, "不是加密备份"],
      [null, "不是加密备份"],
    ];
    for (const [v, msg] of bad) {
      const r = validateEncryptedEnvelope(v);
      expect(r.ok, msg).toBe(false);
      if (!r.ok) expect(r.error).toContain(msg);
      expect(validateEncryptedEnvelope(v).ok).toBe(false);
    }
    // 看起来像加密备份但坏了：识别为加密分支（导入时明确报错不滑到计划解析）
    expect(looksLikeEncryptedBackup({ ...env, iterations: 1 })).toBe(true);
    expect(looksLikeEncryptedBackup({ routines: [] })).toBe(false);
    await expect(decryptBackupText(
      { ...env, iterations: 9_999_999 }, "secret123",
    )).rejects.toThrow("迭代次数");
    await expect(decryptBackupText(env, "")).rejects.toThrow("没输入密码");
  });

  it("明文/密码超上限拒绝加密", async () => {
    await expect(encryptBackupText("x".repeat(8_000_001), "secret123"))
      .rejects.toThrow("超出加密备份上限");
    await expect(encryptBackupText("x", "p".repeat(257))).rejects.toThrow("太长");
  });
});
