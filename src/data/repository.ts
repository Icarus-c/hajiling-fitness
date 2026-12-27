import { validateBackup } from "../core/backup";
import { seedState } from "../core/seed";
import type { AppState } from "../core/types";

/**
 * 数据层：仓储接口隔离存储实现，上层（store/页面）只认这个接口。
 *
 * 当前实现：localStorage（Web 与 Capacitor WebView 都能跑，离线可用）。
 * TODO(v0.4)：Capacitor SQLite 实现替换 localStorage——接口不变，
 *   load/save 换成 SQLite 读写（单表存 JSON 或按实体拆表，届时再定）。
 * TODO(v0.4)：Supabase 同步——开练前一周注册后接入；每行带 client UUID、
 *   updated_at、deleted_at 墓碑，离线改动进 outbox 队列联网补推，
 *   冲突按行级最后写入胜出。现在不要注册、不要连任何外部账号。
 */
export interface StateRepository {
  load(): AppState;
  /** 返回是否真落盘；失败（存储满/隐私模式）调用方必须提示用户，不许静默。 */
  save(state: AppState): boolean;
}

// 与原型相同的 key，原型数据可直接迁移过来。永不改名。
const KEY = "hajiling-fitness-v1";
/** 导入覆盖前的自动快照键（设置里可恢复到导入前）。 */
export const SNAPSHOT_KEY = "hajiling-fitness-import-snapshot";
/** 本地数据坏到读不了时的原始文本隔离键，留着可导出抢救。 */
export const CORRUPT_KEY = "hajiling-fitness-corrupt-backup";

export interface ImportSnapshot {
  savedAt: number;
  state: AppState;
}

/** 隔离区写不下时（存储满）本会话内留一份原文，导出入口还能拿到。 */
let corruptInMemory: string | null = null;

function quarantine(raw: string): void {
  corruptInMemory = raw;
  try {
    // 已有未处理隔离原文时不覆盖：先坏的那份往往才是要抢救的账本
    if (!localStorage.getItem(CORRUPT_KEY)) {
      localStorage.setItem(CORRUPT_KEY, raw);
    }
  } catch { /* 存不下就靠 corruptInMemory + 设置页导出入口 */ }
}

export class LocalStorageRepository implements StateRepository {
  load(): AppState {
    let raw: string | null = null;
    try {
      raw = localStorage.getItem(KEY);
      if (!raw) return seedState();
      let parsed: unknown;
      try {
        parsed = JSON.parse(raw);
      } catch {
        // 截断/语法损坏与结构损坏走同一隔离分支，原文不被后续保存抹掉
        quarantine(raw);
        return seedState();
      }
      const checked = validateBackup(parsed);
      if (checked.ok) return checked.state;
      quarantine(raw);
      return seedState();
    } catch {
      if (raw) quarantine(raw);
      return seedState();
    }
  }

  save(state: AppState): boolean {
    try {
      localStorage.setItem(KEY, JSON.stringify(state));
      return true;
    } catch {
      return false;
    }
  }
}

export const repository: StateRepository = new LocalStorageRepository();

/** 导入覆盖前把当前账本快照一份，导入后悔了能在设置里恢复。 */
export function saveImportSnapshot(state: AppState): boolean {
  try {
    const snap: ImportSnapshot = { savedAt: Date.now(), state };
    localStorage.setItem(SNAPSHOT_KEY, JSON.stringify(snap));
    return true;
  } catch {
    return false;
  }
}

/** 读导入前快照；没有或已坏返回 null（坏快照不许恢复进账本）。 */
export function loadImportSnapshot(): ImportSnapshot | null {
  try {
    const raw = localStorage.getItem(SNAPSHOT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { savedAt?: unknown; state?: unknown };
    const checked = validateBackup(parsed?.state);
    if (!checked.ok) return null;
    return {
      savedAt: typeof parsed.savedAt === "number" ? parsed.savedAt : 0,
      state: checked.state,
    };
  } catch {
    return null;
  }
}

/**
 * 原始账本文本（崩溃页/设置导出抢救用，读不到返回 null）。
 * 有未处理隔离原文时优先返回它：新账本保存后主键已是空白种子，
 * 再优先读主键就永远导不出坏掉的那份原文了。
 */
export function rawStoredState(): string | null {
  try {
    return localStorage.getItem(CORRUPT_KEY) ?? corruptInMemory
      ?? localStorage.getItem(KEY);
  } catch {
    return corruptInMemory;
  }
}

/** 是否有未处理的损坏账本隔离原文（设置页入口显隐用）。 */
export function hasCorruptBackup(): boolean {
  try {
    return Boolean(localStorage.getItem(CORRUPT_KEY) ?? corruptInMemory);
  } catch {
    return Boolean(corruptInMemory);
  }
}

/** 用户导出留底后手动清除隔离原文（调用方负责二次确认）。 */
export function clearCorruptBackup(): void {
  corruptInMemory = null;
  try { localStorage.removeItem(CORRUPT_KEY); } catch { /* 清不掉下次再说 */ }
}

/** 重置为空白账本并落盘（调用方负责二次确认）。 */
export function resetStoredState(): { state: AppState; saved: boolean } {
  const blank = seedState();
  return { state: blank, saved: repository.save(blank) };
}
