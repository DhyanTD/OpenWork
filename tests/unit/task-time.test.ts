import { describe, expect, it } from "vitest";
import type { Segment, Snapshot, Task } from "../../src/contracts";
import {
  deadlineDuration,
  elapsedTime,
  overdueTasks,
  taskRecordings,
  taskTime,
} from "../../src/task-time";

const task = { id: "task", timer_mode: "planned", deadline: 200_000 } as Task;
it("offers the latest closed task recording first and never trims across a gap or interruption", () => {
  const part = (start: number, end: number | null) =>
    ({
      ...snapshot().active!,
      start,
      end,
      interruption_id: null,
    }) as Segment;
  expect(
    taskRecordings(
      [
        part(110, 120),
        part(0, 50),
        { ...part(50, 60), interruption_id: "support" },
        part(60, 80),
        { ...part(80, 110), superseded: true },
        part(120, 130),
        part(130, null),
      ],
      task.id,
    ),
  ).toEqual([
    { start: 110, end: 130 },
    { start: 60, end: 80 },
    { start: 0, end: 50 },
  ]);
});

function snapshot(): Snapshot {
  return {
    now: 101_000,
    today_start: 0,
    task_times: {
      task: {
        confirmed_millis: 600,
        approximate_millis: 600,
        today_millis: 600,
      },
    },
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
describe("deadline warnings", () => {
  it("uses whole days after 24 hours and keeps short delays readable", () => {
    expect(deadlineDuration(30)).toBe("<1m");
    expect(deadlineDuration(360)).toBe("6m");
    expect(deadlineDuration(86399)).toBe("23h 59m");
    expect(deadlineDuration(86400)).toBe("1 day");
    expect(deadlineDuration((270 * 60 + 27) * 60)).toBe("11 days");
  });

  it("counts a split task once after its due time and hides historical blocks after unscheduling", () => {
    const view = snapshot();
    view.state.projects = [
      { id: "p", archived: false } as Snapshot["state"]["projects"][number],
    ];
    const current = {
      ...task,
      project_id: "p",
      status: "open",
      planned_start: 100_000,
      warn_if_overdue: true,
      deleted_at: null,
      settled_at: null,
      later: false,
    };
    view.state.tasks = [current];
    view.state.meta.plan.push({ ...view.state.meta.plan[0], end: 110_000 });
    view.now = 200_000;
    expect(overdueTasks(view, view.now).size).toBe(0);
    view.now += 60_000;
    expect([...overdueTasks(view, view.now)]).toEqual([["task", "1m"]]);
    for (const change of [
      { warn_if_overdue: false },
      { status: "done" },
      { settled_at: 110_000 },
      { deleted_at: 110_000 },
      { planned_start: null },
      { later: true },
    ]) {
      view.state.tasks = [{ ...current, ...change }];
      expect(overdueTasks(view, view.now).size).toBe(0);
    }
  });
});

describe("task time presentation", () => {
  it("continues today's clock on resume without adding older days or the pause", () => {
    const view = snapshot();
    view.task_times.task = {
      confirmed_millis: 6 * 3600_000,
      approximate_millis: 0,
      today_millis: 3600_000,
    };
    const active = view.active!;
    view.active = null;
    expect(taskTime(task, view, 103_900).todayMillis).toBe(3600_000);
    view.active = active;
    view.state.meta.plan[0].end = 10_000_000;
    const time = taskTime(task, view, active.start + 1438_000);
    expect(elapsedTime(time.todayMillis)).toBe("01:23:58");
    expect(elapsedTime(time.sessionMillis)).toBe("00:23:58");
    expect(elapsedTime(time.totalMillis)).toBe("06:23:58");
  });

  it("only adds the part of an overnight session after workspace midnight", () => {
    const view = snapshot();
    view.task_times = {};
    view.today_start = 102_000;
    view.now = 103_000;
    expect(taskTime(task, view, 104_000)).toMatchObject({
      todayMillis: 2000,
      sessionMillis: 4000,
      totalMillis: 4000,
    });
    view.state.meta.recovery_required = true;
    view.state.meta.heartbeat = 101_000;
    expect(taskTime(task, view, 104_000).todayMillis).toBe(0);
  });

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
      todayMillis: 2600,
      sessionMillis: 2000,
      display: { gap: true, running: false },
    });
    state.state.meta.recovery_required = false;
    expect(taskTime(task, state, 900_000).totalMillis).toBe(6200);
    expect(taskTime(task, state, 900_000).todayMillis).toBe(5600);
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
        todayMillis: 600,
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
