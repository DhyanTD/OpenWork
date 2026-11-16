import { describe, expect, it } from "vitest";
import type { Snapshot, Task } from "../../src/contracts";
import { autoStartDisplay } from "../../src/auto-start-display";

const task = {
  id: "task",
  status: "open",
  deleted_at: null,
  auto_start: true,
  auto_start_at: 300_000,
  timer_mode: "deadline",
  deadline: 200_000,
  version: 3,
} as Task;
const snapshot = {
  now: 100_000,
  active: null,
  state: {
    meta: { calendar: { timezone: "UTC" }, recovery_required: false },
    audit: [],
  },
} as unknown as Snapshot;

describe("auto-start explanations", () => {
  it("warns before a reserved start that falls at or after the cutoff", () => {
    expect(autoStartDisplay(task, snapshot)).toMatchObject({
      label: "Blocked by deadline",
      warning: true,
    });
    expect(
      autoStartDisplay({ ...task, auto_start_at: task.deadline }, snapshot)
        .warning,
    ).toBe(true);
    expect(
      autoStartDisplay({ ...task, auto_start_at: 150_000 }, snapshot).warning,
    ).toBe(false);
  });
  it("shows the exact skip event without attributing another task's or an older event", () => {
    const missed = { ...task, auto_start_at: null };
    const state = structuredClone(snapshot);
    state.now = 400_000;
    const reason = "Auto-start skipped because the task deadline has passed";
    state.state.audit = [
      {
        kind: "task_auto_start_skipped",
        reason,
        after: JSON.stringify(missed),
      },
    ] as Snapshot["state"]["audit"];
    expect(autoStartDisplay(missed, state)).toMatchObject({
      label: "Skipped · deadline passed",
      warning: true,
    });
    expect(autoStartDisplay(missed, state).detail).toContain(reason);
    expect(autoStartDisplay({ ...missed, version: 4 }, state).label).toBe(
      "Deadline passed",
    );
    expect(autoStartDisplay({ ...missed, id: "other" }, state).label).toBe(
      "Deadline passed",
    );
  });
  it("keeps disabled tasks and started gap reviews distinct from missed starts", () => {
    expect(
      autoStartDisplay({ ...task, auto_start: false }, snapshot).label,
    ).toBe("Off");
    expect(
      autoStartDisplay({ ...task, status: "done" }, snapshot).warning,
    ).toBe(false);
    const running = structuredClone(snapshot);
    running.active = { activity: { task_id: task.id } } as Snapshot["active"];
    expect(autoStartDisplay(task, running).label).toBe("Running");
    running.state.meta.recovery_required = true;
    expect(autoStartDisplay(task, running).label).toBe("Started · gap review");
  });
  it("does not label a normal manual stop or a stale malformed journal record as a missed start", () => {
    const state = structuredClone(snapshot);
    state.state.audit = [
      { kind: "task_auto_start_skipped", after: "invalid" },
    ] as Snapshot["state"]["audit"];
    expect(
      autoStartDisplay(
        { ...task, auto_start_at: null, timer_mode: "manual" },
        state,
      ),
    ).toMatchObject({ label: "No pending start", warning: false });
  });
});
