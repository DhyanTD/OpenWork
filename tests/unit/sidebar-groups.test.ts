import { describe, expect, it } from "vitest";
import type { Block, Snapshot, Task } from "../../src/contracts";
import { sidebarDateLabel, sidebarTaskGroups } from "../../src/workspace";

function task(id: string, status = "open"): Task {
  return {
    id,
    project_id: "project",
    title: id,
    original_seconds: 1800,
    estimate_seconds: 1800,
    estimate_at: 0,
    low_seconds: null,
    high_seconds: null,
    original_deadline: null,
    deadline: null,
    timer_mode: "manual",
    priority: "normal",
    status,
    order: 0,
    version: 0,
    external: null,
  };
}

function block(task_id: string, start: string): Block {
  const at = Date.parse(start);
  return {
    id: `${task_id}-${start}`,
    task_id,
    start: at,
    end: at + 1_800_000,
    pinned: false,
    manual: true,
  };
}

function snapshot(plan: Block[]): Snapshot {
  return {
    state: {
      meta: {
        calendar: { timezone: "UTC" },
        plan,
      },
    },
    forecast: { blocks: [] },
  } as unknown as Snapshot;
}

describe("sidebar task groups", () => {
  it("shows each task under its first viewed-or-later date and puts old work in Settled", () => {
    const current = task("Current schedule");
    const future = task("Future schedule");
    const past = task("Past schedule");
    const carried = task("Carried forward");
    const unscheduled = task("Unscheduled");
    const completed = task("Completed", "done");
    const groups = sidebarTaskGroups(
      snapshot([
        block(current.id, "2026-11-02T09:00:00Z"),
        block(future.id, "2026-11-04T09:00:00Z"),
        block(past.id, "2026-11-01T09:00:00Z"),
        block(carried.id, "2026-11-01T09:00:00Z"),
        block(carried.id, "2026-11-05T09:00:00Z"),
        block(completed.id, "2026-11-04T09:00:00Z"),
      ]),
      [current, future, past, carried, unscheduled, completed],
      "2026-11-02",
    );

    expect(groups.scheduled).toEqual([
      { date: "2026-11-02", tasks: [current] },
      { date: "2026-11-04", tasks: [future] },
      { date: "2026-11-05", tasks: [carried] },
    ]);
    expect(groups.unscheduled).toEqual([unscheduled]);
    expect(groups.settled).toEqual([completed, past]);
    expect(groups.settledScheduled).toEqual([
      { date: "2026-11-04", tasks: [completed] },
      { date: "2026-11-01", tasks: [past] },
    ]);
    expect(groups.settledUnscheduled).toEqual([]);
  });

  it("dates settled work by its last reservation and keeps completed backlog unscheduled", () => {
    const past = task("Past multi-day work");
    const backlog = task("Completed backlog", "done");
    const state = snapshot([
      block(past.id, "2026-10-30T22:00:00Z"),
      block(past.id, "2026-10-31T22:00:00Z"),
    ]);
    state.state.meta.calendar.timezone = "Asia/Kolkata";
    const groups = sidebarTaskGroups(state, [past, backlog], "2026-11-02");
    expect(groups.settledScheduled).toEqual([
      { date: "2026-11-01", tasks: [past] },
    ]);
    expect(groups.settledUnscheduled).toEqual([backlog]);
  });

  it("uses the timeline forecast while there is no accepted plan", () => {
    const forecastTask = task("Forecast schedule");
    const state = snapshot([]);
    state.forecast.blocks = [block(forecastTask.id, "2026-11-03T09:00:00Z")];

    expect(
      sidebarTaskGroups(state, [forecastTask], "2026-11-02").scheduled,
    ).toEqual([{ date: "2026-11-03", tasks: [forecastTask] }]);
  });

  it("identifies the selected date in the compact sidebar label", () => {
    expect(sidebarDateLabel("2026-11-02", "2026-11-02")).toBe(
      "Selected · Mon, Nov 2",
    );
    expect(sidebarDateLabel("2026-11-03", "2026-11-02")).toBe("Tue, Nov 3");
  });
});
