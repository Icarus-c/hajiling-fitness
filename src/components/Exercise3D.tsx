import { useEffect, useRef, useState } from "react";
import {
  isBuiltin3D, type Exercise3DEntry, type Exercise3DMistake,
} from "../core/exercise3d";
import { loadPrefs } from "../core/prefs";
import {
  loadExercise3DAsset, type AssetSource,
} from "../native/exercise3dAssets";
import { ExercisePlayer } from "../player3d/index";
import type { Sex } from "../player3d/asset";

/**
 * 3D 动作演示（TalktoFit Web 播放器 + three，懒加载 chunk，
 * 点开详情里的「3D 演示」才加载）。常规动作内置离线可看，
 * 其余首次下载后缓存。拖动旋转，朱砂高亮发力肌群，
 * 可切错误姿势对照。离开页面销毁 WebGL 上下文。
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
      accent: 0xd9481f,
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
    playerRef.current?.compare(next, true);
  };

  const pickWrong = (value: boolean) => {
    setWrong(value);
    if (mistake) playerRef.current?.compare(mistake, value);
  };

  const sourceNote = isBuiltin3D(entry)
    ? "内置模型 · 离线可看"
    : source === "cache"
      ? "已缓存 · 离线可看"
      : source === "download"
        ? "首次下载后缓存，之后离线可看"
        : "按需下载 · 下载后缓存";

  return (
    <div className="ex3d">
      <div className="ex3d-stage">
        <canvas
          ref={canvasRef}
          className="ex3d-canvas"
          aria-label={`${name} 3D 动作演示，可拖动旋转`}
        />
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
      <div className="chiprow ex3d-controls">
        <button className="chip" onClick={togglePlay} disabled={status !== "ready"}>
          {playing ? "暂停" : "播放"}
        </button>
        <button
          className={`chip${speed === 0.5 ? " on" : ""}`}
          onClick={() => pickSpeed(0.5)}
        >
          慢放
        </button>
        <button
          className={`chip${speed === 1 ? " on" : ""}`}
          onClick={() => pickSpeed(1)}
        >
          正常速度
        </button>
        <button
          className={`chip${sex === "male" ? " on" : ""}`}
          onClick={() => setSex("male")}
        >
          男模型
        </button>
        <button
          className={`chip${sex === "female" ? " on" : ""}`}
          onClick={() => setSex("female")}
        >
          女模型
        </button>
      </div>
      {entry.mistakes.length > 0 && (
        <div className="chiprow ex3d-controls">
          <button
            className={`chip${mistake === null ? " on" : ""}`}
            onClick={() => pickMistake(null)}
            disabled={status !== "ready"}
          >
            正确姿势
          </button>
          {entry.mistakes.map((m) => (
            <button
              key={m.id}
              className={`chip${mistake?.id === m.id ? " on" : ""}`}
              onClick={() => pickMistake(m)}
              disabled={status !== "ready"}
            >
              错：{m.label}
            </button>
          ))}
          {mistake && (
            <button
              className="chip ex3d-compare"
              onClick={() => pickWrong(!wrong)}
            >
              {wrong ? "看正确对照" : "看错误示范"}
            </button>
          )}
        </div>
      )}
      <p className="ex3d-note">
        拖动旋转 · 朱砂高亮是发力肌群 · {sourceNote}
        {!entry.exact && " · 近似演示（同类变式动作）"}
      </p>
    </div>
  );
}
