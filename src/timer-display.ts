import type { Segment, Snapshot } from "./contracts";
import { timerLimit } from "./timer-limit";

// Presentation only. An open source interval can be awaiting gap resolution;
// its label and clock must not imply that unconfirmed time is recorded work.
export function timerDisplay(
  segment: Segment,
  snapshot: Snapshot,
  at = Math.max(snapshot.now, Date.now()),
) {
  const open = segment.end === null;
  const task = snapshot.state.tasks.find(
    (task) => task.id === segment.activity.task_id,
  );
  const cutoff = task ? timerLimit(task, snapshot) : null;
  const limitName =
    task?.timer_mode === "planned" ? "planned finish" : "deadline";
  const reachedLabel =
    task?.timer_mode === "planned"
      ? "Planned finish reached"
      : "Deadline reached";
  const gap = open && snapshot.state.meta.recovery_required;
  const cutoffReached = open && cutoff !== null && at >= cutoff;
  const running = open && !gap && !cutoffReached;
  const end =
    segment.end ??
    Math.max(
      segment.start,
      Math.min(gap ? snapshot.state.meta.heartbeat : at, cutoff ?? Infinity),
    );
  const label = gap
    ? cutoffReached
      ? `${reachedLabel} · gap review`
      : "Paused · gap review"
    : cutoffReached
      ? `${reachedLabel} · stopping`
      : running
        ? "Live"
        : "Recorded";
  return { end, cutoff, limitName, gap, cutoffReached, running, label };
}
