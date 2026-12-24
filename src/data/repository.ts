import { APP_VERSION, seedState } from "../core/seed";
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
  save(state: AppState): void;
}

// 与原型相同的 key，原型数据可直接迁移过来。
const KEY = "hajiling-fitness-v1";

export class LocalStorageRepository implements StateRepository {
  load(): AppState {
    try {
      const raw = localStorage.getItem(KEY);
      if (!raw) return seedState();
      const parsed = JSON.parse(raw) as AppState;
      if (!parsed || !Array.isArray(parsed.routines)) return seedState();
      parsed.version = APP_VERSION;
      return parsed;
    } catch {
      return seedState();
    }
  }

  save(state: AppState): void {
    try {
      localStorage.setItem(KEY, JSON.stringify(state));
    } catch {
      // 存储满/隐私模式等情况下静默失败，不挡训练；正式版 SQLite 后此问题消失。
    }
  }
}

export const repository: StateRepository = new LocalStorageRepository();
