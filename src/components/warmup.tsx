import { useState } from "react";
import type { WarmupItem } from "../core/warmup";

/** 可勾选清单（热身/放松共用），手账点线行。 */
export function CheckList({ items }: { items: (WarmupItem & { muscleName?: string })[] }) {
  const [done, setDone] = useState<Set<string>>(new Set());
  const toggle = (id: string) =>
    setDone((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  return (
    <ul className="checklist">
      {items.map((it) => {
        const on = done.has(it.id);
        return (
          <li key={it.id} className={on ? "on" : ""}>
            <button
              className={`check small${on ? " on" : ""}`}
              aria-label={`勾选 ${it.title}`}
              aria-pressed={on}
              onClick={() => toggle(it.id)}
            >
              {on ? "✓" : ""}
            </button>
            <span className="checklist-main">
              <b>{it.muscleName ? `${it.muscleName} · ` : ""}{it.title}</b>
              <span className="muted">{it.detail}</span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/** 热身卡：开练后、正式组前显示在训练页内。 */
export function WarmupCard({
  items, onSkip, onDone,
}: {
  items: WarmupItem[];
  onSkip: () => void;
  onDone: () => void;
}) {
  return (
    <div className="card warmupcard">
      <div className="coachnote-head">
        <span className="seal fill">热</span>
        <h3 className="serif">先热身，别一上来就上重量</h3>
      </div>
      <CheckList items={items} />
      <div className="btnrow">
        <button className="btn ghost" onClick={onSkip}>跳过热身</button>
        <button className="btn redbtn" onClick={onDone}>热身完成，开始</button>
      </div>
    </div>
  );
}
