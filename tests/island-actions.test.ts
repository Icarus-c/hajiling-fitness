import { describe, expect, it } from "vitest";
import {
  ISLAND_ACTION_MAX_AGE_MS, parseQueuedIslandActions, planIslandActions,
  trimProcessedIds, type QueuedIslandAction,
} from "../src/core/islandActions";

const NOW = 1_800_000_000_000;
const act = (
  id: string, kind: QueuedIslandAction["kind"], ts = NOW - 1000,
): QueuedIslandAction => ({ id, kind, workoutStartedAt: 123, ts });

describe("parseQueuedIslandActions", () => {
  it("合法队列原样解析", () => {
    const raw = [{ id: "a", kind: "completeSet", workoutStartedAt: 123, ts: NOW }];
    expect(parseQueuedIslandActions(raw)).toEqual([
      { id: "a", kind: "completeSet", workoutStartedAt: 123, ts: NOW },
    ]);
  });

  it("新 kind 全解析，旧 plus30 映射 plus15", () => {
    const kinds = ["nextExercise", "pauseTimer", "resumeTimer", "plus15", "plus30"];
    const raw = kinds.map((kind, i) => ({ id: String(i), kind, workoutStartedAt: 1, ts: NOW }));
    expect(parseQueuedIslandActions(raw).map((a) => a.kind)).toEqual([
      "nextExercise", "pauseTimer", "resumeTimer", "plus15", "plus15",
    ]);
  });

  it("坏条目丢弃不抛错", () => {
    expect(parseQueuedIslandActions(null)).toEqual([]);
    expect(parseQueuedIslandActions("x")).toEqual([]);
    expect(parseQueuedIslandActions([
      null, 42, {}, { id: "", kind: "completeSet" },
      { id: "b", kind: "explode" },
      { id: "c", kind: "skipRest", ts: "soon", workoutStartedAt: NaN },
    ])).toEqual([{ id: "c", kind: "skipRest", workoutStartedAt: 0, ts: 0 }]);
  });
});

describe("planIslandActions 去重/过期", () => {
  it("连点同一条通知同 id 只执行一次", () => {
    const plan = planIslandActions(
      [act("1", "completeSet"), act("1", "completeSet"), act("1", "completeSet")],
      [], NOW,
    );
    expect(plan.toExecute).toHaveLength(1);
    expect(plan.seenIds).toEqual(["1"]);
  });

  it("已处理集合里的 id 不再执行（重复消费）", () => {
    const plan = planIslandActions(
      [act("1", "completeSet"), act("2", "skipRest")], ["1"], NOW,
    );
    expect(plan.toExecute.map((a) => a.id)).toEqual(["2"]);
    expect(plan.seenIds).toEqual(["1", "2"]);
  });

  it("过期动作丢弃但记入 seenIds", () => {
    const old = act("old", "completeSet", NOW - ISLAND_ACTION_MAX_AGE_MS - 1);
    const fresh = act("new", "completeSet", NOW - ISLAND_ACTION_MAX_AGE_MS + 1000);
    const plan = planIslandActions([old, fresh], [], NOW);
    expect(plan.toExecute.map((a) => a.id)).toEqual(["new"]);
    expect(plan.seenIds).toContain("old");
  });

  it("一次消费最多一个 completeSet，其余动作照常", () => {
    const plan = planIslandActions(
      [act("1", "completeSet"), act("2", "completeSet"), act("3", "plus15")],
      [], NOW,
    );
    expect(plan.toExecute.map((a) => a.id)).toEqual(["1", "3"]);
  });

  it("一次消费最多一个 nextExercise（防连跳两动作）", () => {
    const plan = planIslandActions(
      [act("1", "nextExercise"), act("2", "nextExercise"), act("3", "pauseTimer")],
      [], NOW,
    );
    expect(plan.toExecute.map((a) => a.id)).toEqual(["1", "3"]);
  });

  it("按点击时间排序执行", () => {
    const plan = planIslandActions(
      [act("b", "plus15", NOW - 500), act("a", "skipRest", NOW - 5000)],
      [], NOW,
    );
    expect(plan.toExecute.map((a) => a.id)).toEqual(["a", "b"]);
  });

  it("ts=0（旧数据无时间戳）不过期误杀", () => {
    const plan = planIslandActions([act("1", "skipRest", 0)], [], NOW);
    expect(plan.toExecute).toHaveLength(1);
  });
});

describe("trimProcessedIds", () => {
  it("去重并只留最近 N 个", () => {
    expect(trimProcessedIds(["a", "b", "a", "c"], 2)).toEqual(["b", "c"]);
    expect(trimProcessedIds(["a"], 50)).toEqual(["a"]);
  });
});
