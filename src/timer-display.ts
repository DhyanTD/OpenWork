import type { Segment, Snapshot } from "./contracts";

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
  const deadline = task?.timer_mode === "deadline" ? task.deadline : null;
  const gap = open && snapshot.state.meta.recovery_required;
  const deadlineReached = open && deadline !== null && at >= deadline;
  const running = open && !gap && !deadlineReached;
  const end =
    segment.end ??
    Math.max(
      segment.start,
      Math.min(gap ? snapshot.state.meta.heartbeat : at, deadline ?? Infinity),
    );
  const label = gap
    ? deadlineReached
      ? "Deadline reached · gap review"
      : "Paused · gap review"
    : deadlineReached
      ? "Deadline reached · stopping"
      : running
        ? "Live"
        : "Recorded";
  return { end, deadline, gap, deadlineReached, running, label };
}
