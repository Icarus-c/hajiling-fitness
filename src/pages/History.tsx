import { useState } from "react";
import { useApp } from "../store";

/**
 * 历史记录独立页：从设置 · 数据进入，返回回设置。
 * 默认显示最近 10 场，分页展开保留在本页，避免设置页被长列表撑长。
 */
export function HistoryPage() {
  const { state } = useApp();
  const [visible, setVisible] = useState(10);
  const sessions = state.sessions
    .slice()
    .sort((a, b) => b.date.localeCompare(a.date));

  return (
    <section className="card">
      <p className="muted" style={{ marginTop: 0 }}>
        {sessions.length ? `共 ${sessions.length} 场训练` : "还没有训练记录。开练后这里是你的账本。"}
      </p>
      {sessions.length > 0 && (
        <>
          <ul className="ledger">
            {sessions.slice(0, visible).map((session) => (
              <li key={session.id}>
                <span>{session.date} · {session.name}</span>
                <span className="dots" />
                <span className="val">
                  {session.entries.reduce(
                    (total, entry) =>
                      total + entry.sets.filter((set) => set.done && !set.warmup).length,
                    0,
                  )} 组
                </span>
              </li>
            ))}
          </ul>
          {sessions.length > 10 && (
            <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
              {visible < sessions.length && (
                <button
                  type="button"
                  className="btn ghost"
                  onClick={() => setVisible((value) => value + 20)}
                >
                  查看更多（已显示 {Math.min(visible, sessions.length)}/{sessions.length}）
                </button>
              )}
              {visible > 10 && (
                <button type="button" className="btn ghost" onClick={() => setVisible(10)}>
                  收起
                </button>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
}
