import { todayStr } from "../core/seed";
import { FoodSheet } from "../components/sheets";
import { useApp } from "../store";

const REFERENCE: [string, string][] = [
  ["鸡蛋 1 个", "6g"], ["牛奶 250ml", "8g"], ["鸡胸肉 100g", "31g"],
  ["牛肉 100g", "26g"], ["蛋白粉 1 勺", "24g"], ["豆腐 100g", "8g"],
];

export function FoodPage() {
  const { state, proteinToday: p, openSheet, deleteFood } = useApp();
  const target = state.settings.proteinTarget;
  const list = state.food.filter((f) => f.date === todayStr());
  return (
    <>
      <div className="card dark" style={{ position: "relative" }}>
        <div className="cheer cheer-inside">好吃就是没味</div>
        <span className="tag">今日蛋白质</span>
        <div className="big serif" style={{ margin: "8px 0" }}>
          {p}<small style={{ fontSize: 16 }}> / {target} g</small>
        </div>
        <div className="bar"><i style={{ width: `${Math.min(100, (p / target) * 100)}%` }} /></div>
        <p className="muted">增肌先吃够：蛋白质 {target}g/天，再加一餐 400–500 大卡。</p>
        <button className="btn redbtn" onClick={() => openSheet(<FoodSheet />)}>记一餐</button>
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
                <span className="val">{f.protein}g</span>
                <button className="chip" onClick={() => deleteFood(f.id)}>删</button>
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
