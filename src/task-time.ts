import type { Snapshot, Task } from "./contracts";
import { timerDisplay } from "./timer-display";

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

// Rust supplies closed totals across all dates. Only the current session needs
// a ticking presentation, using the same gap/auto-stop bounds as Actual.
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
  const approximateMillis =
    (recorded?.approximate_millis ?? 0) +
    (display && active?.status === "approximate" ? sessionMillis : 0);
  const totalMillis =
    (recorded?.confirmed_millis ?? 0) +
    (recorded?.approximate_millis ?? 0) +
    sessionMillis;
  return { totalMillis, approximateMillis, sessionMillis, display };
}
