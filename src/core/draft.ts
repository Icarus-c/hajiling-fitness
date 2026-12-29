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
  const clones = new WeakMap<object, AnyObj>();
  const cloneSet = new Set<AnyObj>();
  // 来自状态树（被代理 get 访问过）的原对象：解包时跳过，不做无谓深遍历
  const originals = new WeakSet<object>();
  const proxyTarget = new WeakMap<object, object>();
  const proxies = new WeakMap<object, object>();
  let modified = false;
  // 子对象可被多个父键共享（塞进新容器时），克隆时逐个父槽位都要换成克隆
  const parents = new WeakMap<object, { parent: AnyObj; key: string | symbol }[]>();
  function linkParent(child: object, parent: AnyObj, key: string | symbol): void {
    const links = parents.get(child) ?? [];
    if (!links.some((l) => l.parent === parent && l.key === key)) {
      links.push({ parent, key });
      parents.set(child, links);
    }
  }

  function cloneOf(target: AnyObj): AnyObj {
    let c = clones.get(target);
    if (!c) {
      c = Array.isArray(target) ? [...target] as unknown as AnyObj : { ...target };
      clones.set(target, c);
      cloneSet.add(c);
      for (const link of parents.get(target) ?? []) {
        const parentClone = cloneOf(link.parent);
        if (parentClone[link.key] === target) parentClone[link.key] = c;
        else {
          // 数组 splice 重排后键位已变：在父克隆里按引用找位置再挂
          for (const k of Object.keys(parentClone)) {
            if (parentClone[k] === target) { parentClone[k] = c; break; }
          }
        }
      }
    }
    return c;
  }

  /** 草稿代理 → 独立纯 JSON 深拷贝快照（直接把 draft 子对象赋给另一字段时切断父链共享）。 */
  function toPlainSnapshot(v: unknown, seen: Set<object>): unknown {
    if (!isPlainTree(v)) return v;
    const target = proxyTarget.get(v as object) ?? (v as object);
    const src = clones.get(target) ?? target;
    if (seen.has(src)) throw new Error("draft: circular reference");
    seen.add(src);
    if (Array.isArray(src)) {
      const out = (src as unknown[]).map((item) => toPlainSnapshot(item, seen));
      seen.delete(src);
      return out;
    }
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(src)) out[k] = toPlainSnapshot((src as AnyObj)[k], seen);
    seen.delete(src);
    return out;
  }

  /**
   * 只遍历「新构造的容器」解包内部嵌套代理：普通中间容器（如
   * entries: active.entries.map(e => ({...e, sets: e.sets})) 里的 entries
   * 从未赋给 draft 属性，也必须递归进去，否则 sets 代理会进状态树。
   * 遇原状态子对象或克隆对象即止（它们内部不可能残留代理）。
   */
  function unwrapNewContainers(container: AnyObj, seen: Set<object>): void {
    if (seen.has(container)) return;
    seen.add(container);
    for (const key of Object.keys(container)) {
      const v = container[key];
      if (!isPlainTree(v)) continue;
      const target = proxyTarget.get(v as object);
      if (target) {
        container[key] = clones.get(target) ?? target;
        // 记录新父槽位：之后经新路径改它，克隆能挂回新容器而不是只挂原字段
        linkParent(target, container, key);
      } else if (!originals.has(v as object) && !cloneSet.has(v as AnyObj)) {
        unwrapNewContainers(v as AnyObj, seen);
      }
    }
  }

  function wrap(target: AnyObj): AnyObj {
    originals.add(target);
    const hit = proxies.get(target);
    if (hit) return hit as AnyObj;
    const proxy = new Proxy(target, {
      get(t, key, receiver) {
        const src = clones.get(t) ?? t;
        const v = Reflect.get(src, key, receiver);
        if (isPlainTree(v)) {
          if (!proxyTarget.has(v as object)) linkParent(v as object, t, key);
          return wrap(v as AnyObj);
        }
        return v;
      },
      set(t, key, value) {
        modified = true;
        const c = cloneOf(t);
        if (isPlainTree(value)) {
          if (proxyTarget.has(value as object)) {
            // 直接赋草稿代理（d.a = d.b）：深拷贝快照，之后改 d.a 不落到 d.b
            value = toPlainSnapshot(value, new Set());
          } else {
            // 赋新构造对象/数组：当场递归解包嵌套代理，不留僵尸 Proxy；
            // 记录其父槽位，之后经 draft 改它时克隆能挂回这里
            unwrapNewContainers(value as AnyObj, new Set());
            linkParent(value as object, t, key);
          }
        }
        return Reflect.set(c, key, value);
      },
      deleteProperty(t, key) {
        modified = true;
        return Reflect.deleteProperty(cloneOf(t), key);
      },
      has(t, key) { return Reflect.has(clones.get(t) ?? t, key); },
      ownKeys(t) { return Reflect.ownKeys(clones.get(t) ?? t); },
      getOwnPropertyDescriptor(t, key) {
        const d = Reflect.getOwnPropertyDescriptor(clones.get(t) ?? t, key);
        if (!d) return d;
        return { ...d, configurable: key === "length" && Array.isArray(t) ? false : true };
      },
    });
    proxies.set(target, proxy);
    proxyTarget.set(proxy, target);
    return proxy;
  }

  return {
    draft: isPlainTree(base) ? (wrap(base as AnyObj) as T) : base,
    finalize(): T {
      if (!modified || !isPlainTree(base)) return base;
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
