import { useEffect, useRef, useState } from "react";
import type {
  Exercise3DEntry, Exercise3DMistake,
} from "../core/exercise3d";
import { loadPrefs } from "../core/prefs";
import {
  loadExercise3DAsset, type AssetSource,
} from "../native/exercise3dAssets";
import { ExercisePlayer } from "../player3d/index";
import type { Sex } from "../player3d/asset";
import { useBackHandler } from "./useBackHandler";

/** 正误语义色，与 player3d 的 GOOD/BAD、CSS --ex3d-good/bad 同值。 */
const GOOD = 0x2fa84f;
const BAD = 0xe23b2e;

/**
 * 3D 动作演示（TalktoFit Web 播放器 + three，懒加载 chunk，
 * 点开详情里的「3D 演示」才加载）。常规动作内置离线可看，
 * 其余首次下载后缓存。拖动旋转、双指缩放看细节（仅画布内，
 * 页面缩放仍关）；正误语义色（用户明确要求，
 * 仅此功能例外）：正确姿势绿色、错误姿势红色，模型标记与
 * 姿势按钮同步，可切错误姿势对照。全屏是一整层浮在详情页上：模型满屏为底，
 * 名称/×/全部控制钮以液态玻璃（LeiBox liquid-glass-button 的
 * 玻璃质感，CSS 实现，避免每钮一个 WebGL 上下文）浮在模型上面，
 * 无小字说明；同一 canvas 靠 CSS 撑满，ResizeObserver 自动重绘，
 * 不重建 WebGL 上下文；右上角圆 × / 系统返回键关闭。
 * 离开页面销毁 WebGL 上下文。
 */
export function Exercise3D({ entry, name }: {
  entry: Exercise3DEntry;
  name: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const playerRef = useRef<ExercisePlayer | null>(null);
  const [sex, setSex] = useState<Sex>(() =>
    loadPrefs().gender === "female" ? "female" : "male");
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [error, setError] = useState("");
  const [source, setSource] = useState<AssetSource | null>(null);
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState(1);
  const [mistake, setMistake] = useState<Exercise3DMistake | null>(null);
  const [wrong, setWrong] = useState(true);
  const [nonce, setNonce] = useState(0);
  const [full, setFull] = useState(false);

  // 全屏时系统返回键先关全屏，不退详情页
  useBackHandler(full, () => { setFull(false); return true; });

  // 全屏锁背景滚动，Esc 也能关（网页预览）
  useEffect(() => {
    if (!full) return undefined;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setFull(false);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKey);
    };
  }, [full]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let cancelled = false;
    setStatus("loading");
    setError("");
    setMistake(null);
    setWrong(true);
    setPlaying(true);
    const player = new ExercisePlayer(canvas, {
      loadBytes: (path, signal) =>
        loadExercise3DAsset(path, signal, (src, p) => {
          if (p === `clips/${entry.id}-${sex}.bin`) setSource(src);
        }),
      accent: GOOD,
      background: null,
    });
    playerRef.current = player;
    player.speed = speed;
    player.load(entry.id, sex, entry.shares)
      .then((ok) => {
        if (cancelled) return;
        if (ok) setStatus("ready");
        else {
          setStatus("error");
          setError("3D 模型没加载出来，点重试。");
        }
      })
      .catch((e: unknown) => {
        if (cancelled) return;
        setStatus("error");
        setError(e instanceof Error ? e.message : "3D 模型没加载出来，点重试。");
      });
    return () => {
      cancelled = true;
      player.dispose();
      if (playerRef.current === player) playerRef.current = null;
    };
    // speed 只在创建时带入，之后由按钮直接改 player.speed
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entry, sex, nonce]);

  const togglePlay = () => {
    const player = playerRef.current;
    if (!player) return;
    if (playing) player.pause();
    else player.play();
    setPlaying(!playing);
  };

  const pickSpeed = (value: number) => {
    setSpeed(value);
    if (playerRef.current) playerRef.current.speed = value;
  };

  const pickMistake = (next: Exercise3DMistake | null) => {
    setMistake(next);
    setWrong(true);
    // 选错误姿势→红色，回到正确→绿色（发力肌群高亮同步）
    playerRef.current?.setColors(next ? BAD : GOOD, null);
    playerRef.current?.compare(next, true);
  };

  const pickWrong = (value: boolean) => {
    setWrong(value);
    playerRef.current?.setColors(value ? BAD : GOOD, null);
    if (mistake) playerRef.current?.compare(mistake, value);
  };

  return (
    <div className={`ex3d${full ? " ex3d-full" : ""}`}>
      <div className="ex3d-stage">
        <canvas
          ref={canvasRef}
          className="ex3d-canvas"
          aria-label={`${name} 3D 动作演示，可拖动旋转`}
        />
        {full && (
          <span className="ex3d-fullname serif">
            {name}{entry.exact ? "" : " · 近似演示"}
          </span>
        )}
        <button
          className="ex3d-glassbtn"
          onClick={() => setFull(!full)}
          aria-label={full ? "关闭全屏" : "全屏放大看细节"}
        >
          {full ? (
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none"
              stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"
              aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          ) : (
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none"
              stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"
              strokeLinejoin="round" aria-hidden="true">
              <path d="M9 4H4v5M15 4h5v5M9 20H4v-5M15 20h5v-5" />
            </svg>
          )}
        </button>
        {status === "loading" && (
          <p className="ex3d-overlay">
            {source === "download" ? "下载 3D 模型中…" : "加载 3D 模型中…"}
          </p>
        )}
        {status === "error" && (
          <div className="ex3d-overlay">
            <p>{error}</p>
            <button className="chip" onClick={() => setNonce((n) => n + 1)}>
              重试
            </button>
          </div>
        )}
      </div>
      <div className="ex3d-float">
        <div className="ex3d-row">
          <button className="ex3d-btn ex3d-play" onClick={togglePlay}
            disabled={status !== "ready"}
            aria-label={playing ? "暂停" : "播放"}>
            {playing ? "❚❚" : "▶"}
          </button>
          <div className="ex3d-seg" role="group" aria-label="速度">
            <button className={speed === 0.5 ? "on" : ""}
              onClick={() => pickSpeed(0.5)}>慢放</button>
            <button className={speed === 1 ? "on" : ""}
              onClick={() => pickSpeed(1)}>正常</button>
          </div>
          <div className="ex3d-seg" role="group" aria-label="模型">
            <button className={sex === "male" ? "on" : ""}
              onClick={() => setSex("male")}>男</button>
            <button className={sex === "female" ? "on" : ""}
              onClick={() => setSex("female")}>女</button>
          </div>
        </div>
        {entry.mistakes.length > 0 && (
          <div className="ex3d-row ex3d-poses">
            <button className={`ex3d-btn ex3d-good${mistake === null ? " on" : ""}`}
              onClick={() => pickMistake(null)} disabled={status !== "ready"}>
              正确
            </button>
            {entry.mistakes.map((m) => (
              <button key={m.id}
                className={`ex3d-btn ex3d-bad${mistake?.id === m.id ? " on" : ""}`}
                onClick={() => pickMistake(m)} disabled={status !== "ready"}>
                {m.label}
              </button>
            ))}
            {mistake && (
              <button className={`ex3d-btn ex3d-compare ${wrong ? "ex3d-good" : "ex3d-bad"}`}
                onClick={() => pickWrong(!wrong)}>
                {wrong ? "看正确" : "看错误"}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
