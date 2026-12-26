import { Component, type ReactNode } from "react";
import { validateBackup } from "../core/backup";
import {
  rawStoredState, resetStoredState, saveImportSnapshot,
} from "../data/repository";

/**
 * 崩溃兜底：页面渲染抛错不白屏。给三条路——重新打开、
 * 导出原始账本抢救、重置为空白账本（二次确认）。
 * 样式只用现有 card/btn，不依赖可能已崩的 store。
 */
interface Props {
  children: ReactNode;
}

interface State {
  error: Error | null;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error): void {
    // 只打本地控制台，不上报、不带用户数据
    console.error("二十斤页面崩溃", error);
  }

  private exportRaw = (): void => {
    const raw = rawStoredState() ?? "{}";
    const a = document.createElement("a");
    a.href = URL.createObjectURL(
      new Blob([raw], { type: "application/json" }),
    );
    a.download = `fitness-raw-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };

  private reset = (): void => {
    if (!window.confirm("重置为空白账本？当前计划和记录会清空。建议先导出原始账本。")) return;
    if (!window.confirm("再确认一次：真的清空，重新开始？")) return;
    try {
      const raw = rawStoredState();
      const checked = raw ? validateBackup(JSON.parse(raw)) : null;
      if (checked?.ok) saveImportSnapshot(checked.state);
    } catch { /* 原文已可导出，留不了快照不挡重置 */ }
    if (!resetStoredState().saved) {
      window.alert("重置没存上：设备存储可能已满，先导出原始账本再清理空间。");
      return;
    }
    window.location.reload();
  };

  render(): ReactNode {
    if (!this.state.error) return this.props.children;
    return (
      <div style={{ padding: 18, maxWidth: 520, margin: "40px auto" }}>
        <div className="card">
          <span className="tag">账本卡住了</span>
          <h2 className="serif" style={{ marginTop: 8 }}>这一页没打开，先别慌。</h2>
          <p className="muted">
            数据还存在这台设备里。可以先重新打开；还不行就导出原始账本留底，
            最后再重置为空白账本重新开始。
          </p>
          <button className="btn" onClick={() => window.location.reload()}>
            重新打开
          </button>
          <div style={{ height: 10 }} />
          <button className="btn ghost" onClick={this.exportRaw}>
            导出原始账本
          </button>
          <div style={{ height: 10 }} />
          <button className="btn redbtn" onClick={this.reset}>
            重置为空白账本
          </button>
        </div>
      </div>
    );
  }
}
