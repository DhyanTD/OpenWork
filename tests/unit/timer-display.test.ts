import { describe, expect, it } from "vitest";
import { timerDisplay } from "../../src/timer-display";
import type { Segment, Snapshot } from "../../src/contracts";

const segment: Segment = {
  id: "session",
  start: 100_000,
  end: null,
  activity: {
    title: "Bounded work",
    task_id: "task",
    project_id: null,
    category: "focus",
    notes: "",
  },
  timezone: "UTC",
  interruption_id: null,
  status: "confirmed",
  source: "timer",
  supersedes: null,
  superseded: false,
};
const snapshot = {
  now: 200_000,
  state: {
    tasks: [{ id: "task", timer_mode: "deadline", deadline: 180_000 }],
    meta: { heartbeat: 120_000, recovery_required: true },
  },
} as Snapshot;

describe("timer gap presentation", () => {
  it("keeps a bounded timer frozen at its heartbeat across the deadline and later refreshes", () => {
    const before = structuredClone(snapshot);
    const paused = timerDisplay(segment, snapshot, 150_000);
    const expired = timerDisplay(segment, snapshot, 300_000);
    expect(paused).toMatchObject({
      end: 120_000,
      running: false,
      label: "Paused · gap review",
    });
    expect(expired).toMatchObject({
      end: 120_000,
      running: false,
      label: "Deadline reached · gap review",
    });
    expect(timerDisplay(segment, snapshot, 3_600_000).end).toBe(expired.end);
    expect(snapshot).toEqual(before);
    expect(segment.end).toBeNull();
  });

  it("caps a covered deadline while the worker completes its stop", () => {
    const pending = structuredClone(snapshot);
    pending.state.meta.recovery_required = false;
    expect(timerDisplay(segment, pending)).toMatchObject({
      end: 180_000,
      running: false,
      label: "Deadline reached · stopping",
    });
    expect(timerDisplay(segment, pending, 150_000)).toMatchObject({
      end: 150_000,
      running: true,
      label: "Live",
    });
  });

  it("freezes manual timers and general activities without inventing a deadline", () => {
    const manual = structuredClone(snapshot);
    manual.state.tasks[0].timer_mode = "manual";
    expect(timerDisplay(segment, manual, 3_600_000)).toMatchObject({
      end: 120_000,
      cutoff: null,
      cutoffReached: false,
      label: "Paused · gap review",
    });
    expect(
      timerDisplay(
        { ...segment, activity: { ...segment.activity, task_id: null } },
        snapshot,
      ),
    ).toMatchObject({ end: 120_000, cutoff: null });
  });

  it("retains an explicitly corrected closed record even beyond a task deadline", () => {
    expect(timerDisplay({ ...segment, end: 210_000 }, snapshot)).toMatchObject({
      end: 210_000,
      gap: false,
      running: false,
      label: "Recorded",
    });
  });
});

describe("planned finish timer display", () => {
  function planned() {
    const state = structuredClone(snapshot);
    state.state.tasks[0].timer_mode = "planned";
    state.state.meta.recovery_required = false;
    state.state.meta.plan = [
      {
        id: "reservation",
        task_id: "task",
        start: 100000,
        end: 500000,
        pinned: false,
        manual: true,
      },
    ];
    return state;
  }
  it("uses the accepted finish even when the agreed deadline is earlier", () => {
    expect(timerDisplay(segment, planned(), 200000)).toMatchObject({
      end: 200000,
      cutoff: 500000,
      running: true,
      cutoffReached: false,
    });
  });
  it("updates the cutoff after rescheduling without drawing future actual work", () => {
    const state = planned();
    state.state.meta.plan[0].end = 800000;
    expect(timerDisplay(segment, state, 300000)).toMatchObject({
      end: 300000,
      cutoff: 800000,
      running: true,
    });
    expect(segment.end).toBeNull();
  });
  it("freezes a gap and labels the planned limit while awaiting bounded review", () => {
    const state = planned();
    state.state.meta.recovery_required = true;
    expect(timerDisplay(segment, state, 900000)).toMatchObject({
      end: 120000,
      cutoff: 500000,
      running: false,
      label: "Planned finish reached · gap review",
    });
  });
});
