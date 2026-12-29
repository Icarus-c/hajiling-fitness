import { useState } from "react";
import { useApp } from "../store";

/**
 * 历史记录独立页：从设置 · 数据进入，返回回设置。
 * 默认显示最近 10 场，分页展开保留在本页，避免设置页被长列表撑长。
 * 每行可展开看每组明细，并可跳手账工具编辑对应场次。
 */
export function HistoryPage() {
  const { state, go, toast } = useApp();
  const [visible, setVisible] = useState(10);
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const sessions = state.sessions
    .slice()
    .sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);

  return (
    <section className="card">
      <p className="muted" style={{ marginTop: 0 }}>
        {sessions.length ? `共 ${sessions.length} 场训练，点一行看明细` : "还没有训练记录。开练后这里是你的账本。"}
      </p>
      {sessions.length > 0 && (
        <>
          <ul className="ledger">
            {sessions.slice(0, visible).map((session) => {
              const expanded = expandedId === session.id;
              return (
                <li key={session.id} style={{ flexWrap: "wrap" }}>
                  <button
                    type="button"
                    className="chip"
                    aria-expanded={expanded}
                    onClick={() => setExpandedId(expanded ? null : session.id)}
                  >
                    {expanded ? "收起" : "明细"}
                  </button>
                  <span>{session.date} · {session.name}</span>
                  <span className="dots" />
                  <span className="val">
                    {session.entries.reduce(
                      (total, entry) =>
                        total + entry.sets.filter((set) => set.done && !set.warmup).length,
                      0,
                    )} 组
                  </span>
                  {expanded && (
                    <div style={{ flexBasis: "100%", marginTop: 8 }}>
                      {session.entries.map((entry, ei) => (
                        <div key={`${entry.exId}-${ei}`} style={{ marginBottom: 8 }}>
                          <b>{entry.name}</b>
                          <ul className="ledger">
                            {entry.sets.map((set, si) => (
                              <li key={si}>
                                <span>
                                  {set.warmup
                                    ? "热身组"
                                    : `第${entry.sets.slice(0, si + 1).filter((x) => !x.warmup).length}组`}
                                </span>
                                <span className="dots" />
                                <span className="val">
                                  {set.done
                                    ? `${set.weight}kg × ${set.reps}${set.pr ? " · PR" : ""}`
                                    : "未完成"}
                                </span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      ))}
                      <button
                        type="button"
                        className="btn ghost small"
                        onClick={() => {
                          go("tools");
                          toast(`在「历史编辑 · 补记」里选 ${session.date} · ${session.name} 即可修改`);
                        }}
                      >
                        去编辑这场
                      </button>
                    </div>
                  )}
                </li>
              );
            })}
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
