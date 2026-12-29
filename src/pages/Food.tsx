import { todayStr } from "../core/seed";
import { effectiveProteinTarget } from "../core/logic";
import {
  effectiveKcalTarget, kcalDirection, kcalDirectionHint,
  kcalDirectionLabel, kcalOn,
} from "../core/calories";
import { FoodSheet } from "../components/sheets";
import { PROTEIN_PER_KG, resolveGoal } from "../core/goal";
import { useApp } from "../store";

const REFERENCE: [string, string][] = [
  ["鸡蛋 1 个", "6g"], ["牛奶 250ml", "8g"], ["鸡胸肉 100g", "31g"],
  ["牛肉 100g", "26g"], ["蛋白粉 1 勺", "24g"], ["豆腐 100g", "8g"],
];

export function FoodPage() {
  const { state, proteinToday: p, openSheet, deleteFood } = useApp();
  const target = effectiveProteinTarget(state);
  const list = state.food.filter((f) => f.date === todayStr());
  const kcalToday = kcalOn(state.food, todayStr());
  const kcalTarget = effectiveKcalTarget(state);
  const dir = kcalDirection(state);
  const factor = PROTEIN_PER_KG[resolveGoal(state) ?? "gain"];
  const kcalLeft = kcalTarget - kcalToday;
  return (
    <>
      <div className="card dark" style={{ position: "relative" }}>
        <div className="cheer cheer-inside">好吃就是没味</div>
        <span className="tag">今日蛋白质</span>
        <div className="big serif" style={{ margin: "8px 0" }}>
          {p}<small style={{ fontSize: 16 }}>{target > 0 ? ` / ${target} g` : " g"}</small>
        </div>
        <div className="bar"><i style={{ width: `${target > 0 ? Math.min(100, (p / target) * 100) : 0}%` }} /></div>
        <p className="muted">{target > 0
          ? `先吃够：蛋白质 ${target}g/天${state.settings.proteinTarget > 0 ? "" : `（按体重×${factor}自动算）`}。`
          : `先记一次体重，蛋白质目标按体重×${factor} 自动算。`}</p>
        <button className="btn redbtn" onClick={() => openSheet(<FoodSheet />)}>记一餐</button>
        <p className="muted" style={{ fontSize: 12.5, marginBottom: 0 }}>
          若在设置里开了拍照识别，记一餐时选的那张照片（压缩后）会发给所选 AI
          服务商估算蛋白质/热量，Key 只作鉴权头；不发训练记录和历史饮食，
          识别结果核对改好再保存。手填则不联网。
        </p>
      </div>
      <div className="card">
        <span className="tag">今日热量{dir ? ` · ${kcalDirectionLabel(dir)}` : ""}</span>
        <div className="big serif" style={{ margin: "8px 0" }}>
          {kcalToday}<small style={{ fontSize: 16 }}>{kcalTarget > 0 ? ` / ${kcalTarget} 千卡` : " 千卡"}</small>
        </div>
        <div className="bar"><i style={{ width: `${kcalTarget > 0 ? Math.min(100, (kcalToday / kcalTarget) * 100) : 0}%` }} /></div>
        <p className="muted">
          {kcalTarget > 0
            ? kcalLeft >= 0
              ? `还差 ${kcalLeft} 千卡。${kcalDirectionHint(state)}`
              : `已超 ${-kcalLeft} 千卡。${dir === "gain" ? "增肌期超一点没事，别天天超。" : dir === "cut" ? "减脂期今天就收一收，明天拉回来。" : "偶尔超一顿没事，看周均。"}`
            : kcalDirectionHint(state)}
        </p>
      </div>
      <div className="card">
        <h3 className="serif">今天吃了</h3>
        {list.length === 0 ? (
          <p className="muted">还没记。点上面记第一餐。</p>
        ) : (
          <ul className="ledger">
            {list.map((f) => (
              <li key={f.id}>
                <span>{f.name}</span>
                <span className="dots" />
                <span className="val">{f.protein}g{f.kcal ? ` · ${f.kcal}千卡` : ""}</span>
                <button className="chip" onClick={() => {
                  if (window.confirm(`删掉「${f.name}（${f.protein}g 蛋白质）」这条记录？`)) {
                    deleteFood(f.id);
                  }
                }}>删</button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="card">
        <h3 className="serif">快捷参考</h3>
        <ul className="ledger">
          {REFERENCE.map(([name, val]) => (
            <li key={name}>
              <span>{name}</span>
              <span className="dots" />
              <span className="val">{val}</span>
            </li>
          ))}
        </ul>
      </div>
    </>
  );
}
