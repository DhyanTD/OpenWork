import { describe, expect, it } from "vitest";
import type { Snapshot, Task } from "../../src/contracts";
import { elapsedTime, taskTime } from "../../src/task-time";

const task = { id: "task", timer_mode: "planned", deadline: 200_000 } as Task;
function snapshot(): Snapshot {
  return {
    now: 101_000,
    task_times: { task: { confirmed_millis: 600, approximate_millis: 600 } },
    active: {
      id: "session",
      start: 100_000,
      end: null,
      superseded: false,
      status: "confirmed",
      activity: { task_id: "task", category: "focus" },
    },
    state: {
      tasks: [task],
      meta: {
        recovery_required: false,
        heartbeat: 102_000,
        plan: [{ task_id: "task", end: 105_000 }],
      },
    },
  } as unknown as Snapshot;
}
describe("task time presentation", () => {
  it("adds the live session once to all-date Rust totals and rounds only the combined clock", () => {
    const state = snapshot();
    expect(taskTime(task, state, 103_900)).toMatchObject({
      totalMillis: 5100,
      approximateMillis: 600,
      sessionMillis: 3900,
    });
    expect(elapsedTime(taskTime(task, state, 103_900).totalMillis)).toBe(
      "00:00:05",
    );
    expect(taskTime(task, state, 103_900)).toEqual(
      taskTime(task, state, 103_900),
    );
  });
  it("freezes a gap at the heartbeat and caps a pending auto-stop without claiming future plan time", () => {
    const state = snapshot();
    state.state.meta.recovery_required = true;
    expect(taskTime(task, state, 900_000)).toMatchObject({
      totalMillis: 3200,
      sessionMillis: 2000,
      display: { gap: true, running: false },
    });
    state.state.meta.recovery_required = false;
    expect(taskTime(task, state, 900_000).totalMillis).toBe(6200);
    state.state.meta.plan[0].end = 150_000;
    expect(taskTime(task, state, 103_000).totalMillis).toBe(4200);
  });
  it("keeps stopped totals stable when another task, break or recovery is active", () => {
    for (const change of [
      { task_id: "other", category: "focus" },
      { task_id: "task", category: "break" },
      { task_id: "task", category: "recovery" },
    ]) {
      const state = snapshot();
      state.active!.activity = { ...state.active!.activity, ...change };
      expect(taskTime(task, state, 900_000)).toMatchObject({
        totalMillis: 1200,
        sessionMillis: 0,
        display: null,
      });
    }
  });
  it("retains totals after stop/reload and identifies approximate time without duplicating the closed session", () => {
    const state = snapshot();
    state.active = null;
    state.task_times.task!.confirmed_millis += 5000;
    expect(taskTime(task, state, 900_000)).toMatchObject({
      totalMillis: 6200,
      approximateMillis: 600,
      sessionMillis: 0,
    });
    expect(taskTime(task, structuredClone(state), 1_000_000).totalMillis).toBe(
      6200,
    );
    expect(taskTime({ ...task, id: "new" }, state, 900_000).totalMillis).toBe(
      0,
    );
  });
  it("ignores superseded and unallocated active records and never wraps hours at midnight", () => {
    const state = snapshot();
    state.active!.superseded = true;
    expect(taskTime(task, state, 103_000).sessionMillis).toBe(0);
    state.active!.superseded = false;
    state.active!.status = "unallocated";
    expect(taskTime(task, state, 103_000).sessionMillis).toBe(0);
    expect(elapsedTime(100 * 3600_000 + 61_999)).toBe("100:01:01");
    expect(elapsedTime(-1)).toBe("00:00:00");
  });
});
