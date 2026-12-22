import type { Action, Segment, Snapshot, Task } from "./contracts";
import { duration } from "./api";
import { timerDisplay } from "./timer-display";
import { timerLimit } from "./timer-limit";

// A manual replacement can divide a single timer into adjacent pieces.
// Keep gaps, interruptions and other tasks outside the proposed correction.
export function taskRecordings(segments: Segment[], taskId: string) {
  const recordings: { start: number; end: number }[] = [];
  const closed = segments
    .filter(
      (s) =>
        !s.superseded &&
        s.end !== null &&
        s.end > s.start &&
        s.activity.task_id === taskId &&
        s.activity.category === "focus" &&
        s.interruption_id === null &&
        (s.status === "confirmed" || s.status === "approximate"),
    )
    .sort((a, b) => a.start - b.start);
  for (const segment of closed) {
    const previous = recordings.at(-1);
    if (previous && previous.end === segment.start) previous.end = segment.end!;
    else recordings.push({ start: segment.start, end: segment.end! });
  }
  return recordings.reverse();
}

export function deadlineDuration(seconds: number) {
  const days = Math.floor(seconds / 86400);
  if (days > 0) return days === 1 ? "1 day" : `${days} days`;
  return seconds < 60 ? "<1m" : duration(seconds);
}

// Count each scheduled task once, even when its plan spans multiple days.
// A forecast beyond a future deadline does not mean the deadline has passed.
export function overdueTasks(
  snapshot: Snapshot,
  now: number,
  projectId?: string,
) {
  const { tasks, projects, meta } = snapshot.state;
  const activeProjects = new Set(
    projects
      .filter((p) => !p.archived && (!projectId || p.id === projectId))
      .map((p) => p.id),
  );
  const lastEnd = new Map<string, number>();
  for (const block of meta.plan) {
    lastEnd.set(
      block.task_id,
      Math.max(lastEnd.get(block.task_id) ?? -Infinity, block.end),
    );
  }
  const overdue = new Map<string, string>();
  for (const task of tasks) {
    if (
      !task.warn_if_overdue ||
      task.deadline === null ||
      task.deadline >= now ||
      task.later ||
      task.status === "done" ||
      task.settled_at !== null ||
      task.deleted_at !== null ||
      !activeProjects.has(task.project_id)
    )
      continue;
    const end = lastEnd.get(task.id);
    if (
      end === undefined ||
      (task.planned_start === null && end <= snapshot.now)
    )
      continue;
    overdue.set(task.id, deadlineDuration((now - task.deadline) / 1000));
  }
  return overdue;
}

export function taskStartLabel(task: Task, snapshot: Snapshot) {
  const recorded = snapshot.task_times[task.id];
  return snapshot.state.meta.paused_task_ids.includes(task.id) ||
    (recorded && recorded.confirmed_millis + recorded.approximate_millis > 0)
    ? "Resume"
    : "Start";
}

export function needsManualResume(
  task: Task,
  snapshot: Snapshot,
  now = Math.max(snapshot.now, Date.now()),
) {
  return (
    task.timer_mode === "planned" &&
    taskStartLabel(task, snapshot) === "Resume" &&
    (timerLimit(task, snapshot) ?? 0) <= now
  );
}

export function taskStartAction(task: Task, snapshot: Snapshot): Action {
  if (snapshot.state.meta.paused_task_ids.includes(task.id)) {
    return { kind: "resume_task", task_id: task.id };
  }
  return {
    kind: "start",
    activity: {
      task_id: task.id,
      project_id: task.project_id,
      title: task.title,
      category: "focus",
      notes: "",
    },
  };
}

export function elapsedTime(millis: number): string {
  const seconds = Math.floor(Math.max(0, millis) / 1000);
  return [
    Math.floor(seconds / 3600),
    Math.floor(seconds / 60) % 60,
    seconds % 60,
  ]
    .map((part) => String(part).padStart(2, "0"))
    .join(":");
}

// Rust supplies closed totals for today and all dates. Only the current
// session ticks here, using the same gap/auto-stop bounds as Actual.
export function taskTime(task: Task, snapshot: Snapshot, now: number) {
  const recorded = snapshot.task_times[task.id];
  const active = snapshot.active;
  const display =
    active &&
    active.activity.task_id === task.id &&
    !active.superseded &&
    ["confirmed", "approximate"].includes(active.status) &&
    !["break", "recovery"].includes(active.activity.category)
      ? timerDisplay(active, snapshot, Math.max(snapshot.now, now))
      : null;
  const sessionMillis =
    display && active ? Math.max(0, display.end - active.start) : 0;
  const todayMillis =
    (recorded?.today_millis ?? 0) +
    (display && active
      ? Math.max(0, display.end - Math.max(snapshot.today_start, active.start))
      : 0);
  const approximateMillis =
    (recorded?.approximate_millis ?? 0) +
    (display && active?.status === "approximate" ? sessionMillis : 0);
  const totalMillis =
    (recorded?.confirmed_millis ?? 0) +
    (recorded?.approximate_millis ?? 0) +
    sessionMillis;
  return {
    totalMillis,
    todayMillis,
    approximateMillis,
    sessionMillis,
    display,
  };
}
