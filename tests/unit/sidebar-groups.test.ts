import { describe, expect, it } from "vitest";
import type { Block, Snapshot, Task } from "../../src/contracts";
import { sidebarDateLabel, sidebarTaskGroups } from "../../src/workspace";

function task(id: string, status = "open"): Task {
  return {
    id,
    project_id: "project",
    title: id,
    description: "",
    original_seconds: 1800,
    estimate_seconds: 1800,
    estimate_at: 0,
    low_seconds: null,
    high_seconds: null,
    original_deadline: null,
    deadline: null,
    warn_if_overdue: false,
    timer_mode: "manual",
    auto_start: false,
    auto_start_at: null,
    planned_start: null,
    later: false,
    created_at: Date.parse("2026-11-02T09:00:00Z"),
    settled_at: null,
    deleted_at: null,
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
  it("keeps earlier unfinished work Unsettled and only completed work Settled", () => {
    const current = task("Current schedule");
    const future = task("Future schedule");
    const past = task("Past schedule");
    const carried = task("Carried forward");
    const unscheduled = task("Unscheduled");
    const completed = task("Completed", "done");
    for (const [entry, date] of [
      [current, "2026-11-02"],
      [future, "2026-11-04"],
      [past, "2026-11-01"],
      [carried, "2026-11-01"],
      [completed, "2026-11-04"],
    ] as const) {
      entry.planned_start = Date.parse(`${date}T09:00:00Z`);
    }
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
    ]);
    expect(groups.unscheduled).toEqual([unscheduled]);
    expect(groups.settled).toEqual([completed]);
    expect(groups.settledScheduled).toEqual([
      { date: "2026-11-04", tasks: [completed] },
    ]);
    expect(groups.settledUnscheduled).toEqual([]);
    expect(groups.unsettledScheduled).toEqual([
      { date: "2026-11-01", tasks: [carried, past] },
    ]);
  });

  it("dates settled work by its last reservation and keeps completed backlog unscheduled", () => {
    const past = task("Past multi-day work", "done");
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

  it("keeps a forecast-only task unscheduled until it has a reservation", () => {
    const forecastTask = task("Forecast schedule");
    const state = snapshot([]);
    state.forecast.blocks = [block(forecastTask.id, "2026-11-03T09:00:00Z")];

    expect(
      sidebarTaskGroups(state, [forecastTask], "2026-11-02").unscheduled,
    ).toEqual([forecastTask]);
  });

  it("keeps a task unscheduled after removing its future plan, despite historical blocks", () => {
    const entry = task("Back to backlog");
    const groups = sidebarTaskGroups(
      snapshot([block(entry.id, "2026-11-01T09:00:00Z")]),
      [entry],
      "2026-11-02",
    );
    expect(groups.unscheduled).toEqual([entry]);
    expect(groups.unsettledScheduled).toEqual([]);
  });

  it("uses intended dates across midnight, dates old backlog, and hides deleted tasks", () => {
    const scheduled = task("Scheduled");
    scheduled.planned_start = Date.parse("2026-11-02T20:00:00Z");
    const backlog = task("Backlog");
    const deleted = task("Deleted");
    deleted.deleted_at = Date.parse("2026-11-02T10:00:00Z");
    const state = snapshot([block(scheduled.id, "2026-11-04T09:00:00Z")]);
    state.state.meta.calendar.timezone = "Asia/Kolkata";
    const groups = sidebarTaskGroups(
      state,
      [scheduled, backlog, deleted],
      "2026-11-04",
    );
    expect(groups.unsettledScheduled).toEqual([
      { date: "2026-11-03", tasks: [scheduled] },
    ]);
    expect(groups.unsettledUnscheduled).toEqual([
      { date: "2026-11-02", tasks: [backlog] },
    ]);
    expect(groups.scheduled).toEqual([]);
    expect(groups.unscheduled).toEqual([]);
    expect(groups.settled).toEqual([]);
  });

  it("identifies the selected date in the compact sidebar label", () => {
    expect(sidebarDateLabel("2026-11-02", "2026-11-02")).toBe(
      "Selected · Mon, Nov 2",
    );
    expect(sidebarDateLabel("2026-11-03", "2026-11-02")).toBe("Tue, Nov 3");
  });
});
