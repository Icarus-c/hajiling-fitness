import { Component, type ReactNode } from "react";
import { loadLocalStateLoose, validateBackup } from "../core/backup";
import { todayStr } from "../core/seed";
import {
  corruptBackupRaw, currentMainStateRaw, hasCorruptBackup,
  resetStoredState, saveImportSnapshot,
} from "../data/repository";
import { exportTextFile } from "../native/exportFile";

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
    // 明确导出当前主账本，不拿隔离区的旧坏原文冒充当前备份
    const raw = currentMainStateRaw() ?? "{}";
    void exportTextFile(
      `fitness-raw-backup-${todayStr()}.json`, raw,
    ).then((r) => {
      if (!r.confirmed) {
        window.alert("已触发下载，请确认原始账本文件已保存到设备。");
      }
    });
  };

  private exportCorrupt = (): void => {
    const raw = corruptBackupRaw();
    if (!raw) {
      window.alert("没有隔离区的损坏原文。");
      return;
    }
    void exportTextFile(`fitness-corrupt-backup-${todayStr()}.json`, raw)
      .then((r) => {
        if (!r.confirmed) {
          window.alert("已触发下载，请确认隔离区原文文件已保存到设备。");
        }
      });
  };

  private reset = (): void => {
    if (!window.confirm("重置为空白账本？当前计划和记录会清空。建议先导出原始账本。")) return;
    if (!window.confirm("再确认一次：真的清空，重新开始？")) return;
    // 先保护当前主账本：严格校验过、或宽容修复出的状态都先成功入快照；
    // 快照没存上默认阻止清空（旧隔离原文绝不能顶替当前账本做快照判断）。
    let snapSaved: boolean;
    try {
      const raw = currentMainStateRaw();
      if (!raw) {
        snapSaved = true; // 本来就没有账本，无需快照
      } else {
        const parsed: unknown = JSON.parse(raw);
        const checked = validateBackup(parsed);
        const candidate = checked.ok
          ? checked.state
          : loadLocalStateLoose(parsed).state;
        snapSaved = saveImportSnapshot(candidate);
      }
    } catch { snapSaved = false; }
    if (!snapSaved && !window.confirm(
      "当前账本快照没能存上（可能存储已满）！仍要继续清空吗？建议先取消并导出原始账本。",
    )) {
      return;
    }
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
          {hasCorruptBackup() && (
            <>
              <div style={{ height: 10 }} />
              <button className="btn ghost" onClick={this.exportCorrupt}>
                导出隔离区旧原文
              </button>
            </>
          )}
          <div style={{ height: 10 }} />
          <button className="btn redbtn" onClick={this.reset}>
            重置为空白账本
          </button>
        </div>
      </div>
    );
  }
}
