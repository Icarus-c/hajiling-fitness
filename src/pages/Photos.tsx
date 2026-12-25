import { useEffect, useMemo, useRef, useState } from "react";
import {
  comparePair, photoGapDays, sortPhotos, togglePhotoSelection,
} from "../core/photos";
import {
  loadProgressPhotoUrl, photosOnNative, saveProgressPhoto,
} from "../native/photos";
import { useApp } from "../store";
import type { ProgressPhoto } from "../core/types";

/** 单张照片：文件读入内存显示，文件不在本机（换机导入备份等）显示占位。 */
function PhotoImg({ photo, className }: { photo: ProgressPhoto; className?: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    let alive = true;
    loadProgressPhotoUrl(photo.path).then((u) => {
      if (!alive) return;
      if (u) setUrl(u);
      else setMissing(true);
    });
    return () => { alive = false; };
  }, [photo.path]);
  if (missing) {
    return <div className={`photomissing ${className ?? ""}`}>文件不在本机</div>;
  }
  if (!url) return <div className={`photomissing ${className ?? ""}`}>读取中…</div>;
  return <img className={className} src={url} alt={`${photo.date} 进度照片`} />;
}

/** 两张对比：滑杆左右拖，左旧右新，中间朱砂线。 */
function CompareView({ before, after }: { before: ProgressPhoto; after: ProgressPhoto }) {
  const [pos, setPos] = useState(50);
  const { state } = useApp();
  const gap = photoGapDays({ before, after });
  const weightNear = (date: string) => {
    const w = state.weighIns
      .filter((x) => x.date <= date)
      .sort((a, b) => b.date.localeCompare(a.date))[0];
    return w ? `${w.weight}kg` : null;
  };
  const bw = weightNear(before.date);
  const aw = weightNear(after.date);
  return (
    <div className="card">
      <h3 className="serif">对比 · 相隔 {gap} 天</h3>
      <div className="photocompare">
        <PhotoImg photo={before} className="photolayer" />
        <div
          className="photolayerwrap"
          style={{ clipPath: `inset(0 0 0 ${pos}%)` }}
        >
          <PhotoImg photo={after} className="photolayer" />
        </div>
        <div className="photodivider" style={{ left: `${pos}%` }} />
        <span className="photolab left">{before.date.slice(5)}{bw ? ` · ${bw}` : ""}</span>
        <span className="photolab right">{after.date.slice(5)}{aw ? ` · ${aw}` : ""}</span>
      </div>
      <input
        type="range" min={0} max={100} value={pos}
        className="photoslider"
        aria-label="对比滑杆"
        onChange={(e) => setPos(Number(e.target.value))}
      />
      <p className="muted" style={{ marginBottom: 0 }}>
        左边 {before.date}，右边 {after.date}。拖滑杆看变化，同一光线同一姿势最准。
      </p>
    </div>
  );
}

export function PhotosPage() {
  const { state, addProgressPhoto, deleteProgressPhoto, toast } = useApp();
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<number[]>([]);
  const photos = useMemo(
    () => sortPhotos(state.progressPhotos ?? []),
    [state.progressPhotos],
  );
  const pair = useMemo(
    () => comparePair(photos, selected),
    [photos, selected],
  );
  const native = photosOnNative();

  const onPick = async (f: File) => {
    setBusy(true);
    try {
      const meta = await saveProgressPhoto(f);
      addProgressPhoto(meta);
      toast("照片记上了，只存在这台手机里");
    } catch (e) {
      toast(e instanceof Error ? e.message : "照片存不上，稍后再试");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="card">
        <span className="tag">进度照片</span>
        <h2 className="serif" style={{ marginTop: 8 }}>体重会骗人，照片不会</h2>
        <p className="muted">
          每周同一光线、同一姿势拍一张。点选两张就能滑杆对比。
          照片文件只存本机 App 数据目录，不进备份 JSON，换手机前记得自己另存。
          {!native && "当前是网页预览：照片暂存浏览器里，清浏览器数据会丢，正式记录请在手机 App 里拍。"}
        </p>
        <button
          className="btn redbtn" disabled={busy}
          onClick={() => fileRef.current?.click()}
        >
          {busy ? "存照片中…" : "📷 拍一张 / 选照片"}
        </button>
        <input
          type="file" ref={fileRef} accept="image/*" capture="environment"
          style={{ display: "none" }}
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void onPick(f);
            e.target.value = "";
          }}
        />
      </div>

      {pair && <CompareView before={pair.before} after={pair.after} />}

      <div className="card">
        <h3 className="serif">按日期 · {photos.length} 张</h3>
        {photos.length === 0 ? (
          <p className="muted">还没有照片。开练前先拍一张底片，三个月后对比最有感觉。</p>
        ) : (
          <>
            <p className="muted">
              {selected.length < 2
                ? `已选 ${selected.length}/2 张，再点一张出对比。`
                : "已选两张，对比在上面。再点其他照片换一张。"}
            </p>
            <div className="photogrid">
              {photos.map((ph) => {
                const idx = selected.indexOf(ph.id);
                return (
                  <figure key={ph.id} className="photocell">
                    <button
                      type="button"
                      className={`photobtn${idx >= 0 ? " on" : ""}`}
                      onClick={() => setSelected((cur) => togglePhotoSelection(cur, ph.id))}
                      aria-pressed={idx >= 0}
                    >
                      <PhotoImg photo={ph} className="photothumb" />
                      {idx >= 0 && <span className="photoseal">{idx + 1}</span>}
                    </button>
                    <figcaption>
                      <span className="mono">{ph.date}</span>
                      <button
                        type="button" className="chip"
                        onClick={() => {
                          if (!window.confirm(`删掉 ${ph.date} 这张照片？文件一起删，恢复不了。`)) return;
                          setSelected((cur) => cur.filter((x) => x !== ph.id));
                          deleteProgressPhoto(ph.id);
                          toast("照片删了");
                        }}
                      >
                        删
                      </button>
                    </figcaption>
                  </figure>
                );
              })}
            </div>
          </>
        )}
      </div>
    </>
  );
}
