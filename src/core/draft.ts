/**
 * Copy-on-write 增量草稿：替代 structuredClone 全状态克隆。
 *
 * mutate 拿到的是 Proxy 草稿：读穿透原状态，第一次写某个对象/数组时
 * 才浅克隆它（并标记其父链已克隆），没碰到的分支在 finalize 后
 * 与原状态共享引用——React 靠引用变化判更新的 memo/effect 不再被
 * 无关分支的克隆误触发，大账本打卡也不再整表复制。
 *
 * 约定：状态是纯 JSON 树（无 Date/Map/类实例），与备份格式一致。
 */

type AnyObj = Record<string | symbol, unknown>;

function isPlainTree(v: unknown): v is AnyObj {
  return typeof v === "object" && v !== null;
}

export interface Draft<T> {
  draft: T;
  /** 产出新状态：只含被写分支的克隆，其余共享原引用。无写入返回原状态本身。 */
  finalize(): T;
}

export function createDraft<T>(base: T): Draft<T> {
  // 原对象 -> 克隆（写时产生）
  const clones = new WeakMap<object, AnyObj>();
  // 克隆集合（finalize 时只遍历这些 + 新赋值的容器）
  const cloneSet = new Set<AnyObj>();
  // mutate 新赋值进来的容器（可能内含草稿代理引用，finalize 要解包）
  const assigned = new Set<AnyObj>();
  // 代理 -> 原对象
  const proxyTarget = new WeakMap<object, object>();
  // 原对象 -> 代理（同一分支多次读到同一代理）
  const proxies = new WeakMap<object, object>();
  let modified = false;
  // 子对象 -> 父对象与键（写时沿父链克隆并把克隆挂回父克隆）
  const parents = new WeakMap<object, { parent: AnyObj; key: string | symbol }>();

  function cloneOf(target: AnyObj): AnyObj {
    let c = clones.get(target);
    if (!c) {
      c = Array.isArray(target) ? [...target] as unknown as AnyObj : { ...target };
      clones.set(target, c);
      cloneSet.add(c);
      const link = parents.get(target);
      if (link) {
        const parentClone = cloneOf(link.parent);
        if (parentClone[link.key] === target) {
          parentClone[link.key] = c;
        } else {
          // 数组 splice 重排后键位已变：在父克隆里按引用找位置再挂
          for (const k of Object.keys(parentClone)) {
            if (parentClone[k] === target) { parentClone[k] = c; break; }
          }
        }
      }
    }
    return c;
  }

  function wrap(target: AnyObj): AnyObj {
    const hit = proxies.get(target);
    if (hit) return hit as AnyObj;
    const proxy = new Proxy(target, {
      get(t, key, receiver) {
        const src = clones.get(t) ?? t;
        const v = Reflect.get(src, key, receiver);
        // 数组方法等函数原样返回，调用时 this 是代理，写操作走 set 陷阱
        if (isPlainTree(v)) {
          if (!proxyTarget.has(v as object) && !parents.has(v as object)) {
            parents.set(v as object, { parent: t, key });
          }
          return wrap(v as AnyObj);
        }
        return v;
      },
      set(t, key, value) {
        modified = true;
        if (isPlainTree(value)) assigned.add(value as AnyObj);
        const c = cloneOf(t);
        // 赋回草稿代理时先解包成其克隆/原对象，避免代理进状态
        const raw = isPlainTree(value) && proxyTarget.has(value as object)
          ? clones.get(proxyTarget.get(value as object)!) ?? proxyTarget.get(value as object)!
          : value;
        return Reflect.set(c, key, raw);
      },
      deleteProperty(t, key) {
        modified = true;
        return Reflect.deleteProperty(cloneOf(t), key);
      },
      has(t, key) {
        return Reflect.has(clones.get(t) ?? t, key);
      },
      ownKeys(t) {
        return Reflect.ownKeys(clones.get(t) ?? t);
      },
      getOwnPropertyDescriptor(t, key) {
        const src = clones.get(t) ?? t;
        const d = Reflect.getOwnPropertyDescriptor(src, key);
        if (!d) return d;
        // 数组 length 等不可配置属性须与原对象一致
        return { ...d, configurable: key === "length" && Array.isArray(t) ? false : true };
      },
    });
    proxies.set(target, proxy);
    proxyTarget.set(proxy, target);
    return proxy;
  }

  /** 解包容器内残留的草稿代理（mutate 把 draft 子对象塞进新对象时）。 */
  function unwrap(container: AnyObj, seen: Set<object>): void {
    if (seen.has(container)) return;
    seen.add(container);
    for (const key of Object.keys(container)) {
      const v = container[key];
      if (!isPlainTree(v)) continue;
      const target = proxyTarget.get(v as object);
      if (target) {
        const resolved = clones.get(target) ?? target;
        container[key] = resolved;
        if (cloneSet.has(resolved as AnyObj)) unwrap(resolved as AnyObj, seen);
      } else if (cloneSet.has(v as AnyObj) || assigned.has(v as AnyObj)) {
        unwrap(v as AnyObj, seen);
      }
      // 原状态未改分支不遍历：里面不可能有代理（写入都经过克隆容器）
    }
  }

  return {
    draft: isPlainTree(base) ? (wrap(base as AnyObj) as T) : base,
    finalize(): T {
      if (!modified || !isPlainTree(base)) return base;
      const seen = new Set<object>();
      for (const c of cloneSet) unwrap(c, seen);
      for (const a of assigned) {
        if (!proxyTarget.has(a)) unwrap(a, seen);
      }
      return (clones.get(base as object) ?? base) as T;
    },
  };
}

/** 一步式：对 base 跑 mutate，返回增量更新后的新状态。 */
export function produce<T>(base: T, mutate: (draft: T) => void): T {
  const d = createDraft(base);
  mutate(d.draft);
  return d.finalize();
}

export interface DebouncedSaver<T> {
  /** 安排一次写盘；窗口内多次调用只写最后一份。 */
  schedule(state: T): void;
  /** 立即写掉待写状态（切后台/关键操作）；无待写则什么都不做。 */
  flush(): void;
  /** 丢弃待写状态（导入/恢复/重置已同步写盘时防旧状态覆盖）。 */
  cancel(): void;
  pending(): boolean;
}

/** 写盘防抖：默认 300ms，连续打卡/改数字只落一次盘。 */
export function createDebouncedSaver<T>(
  save: (state: T) => void,
  delayMs = 300,
): DebouncedSaver<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let queued: T | undefined;
  let has = false;
  const clear = () => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
  };
  return {
    schedule(state: T) {
      queued = state;
      has = true;
      clear();
      timer = setTimeout(() => {
        timer = undefined;
        if (!has) return;
        has = false;
        save(queued as T);
        queued = undefined;
      }, delayMs);
    },
    flush() {
      clear();
      if (!has) return;
      has = false;
      save(queued as T);
      queued = undefined;
    },
    cancel() {
      clear();
      has = false;
      queued = undefined;
    },
    pending: () => has,
  };
}
