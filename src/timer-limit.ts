import type { Snapshot, Task } from "./contracts";

export function plannedFinish(task: Task, snapshot: Snapshot): number | null {
  const ends = snapshot.state.meta.plan
    .filter((b) => b.task_id === task.id)
    .map((b) => b.end);
  return ends.length ? Math.max(...ends) : null;
}
// Display the accepted timer rule. The Rust worker owns stopping/persistence.
export function timerLimit(task: Task, snapshot: Snapshot): number | null {
  if (
    snapshot.active?.activity.task_id === task.id &&
    snapshot.active.activity.manual_stop
  ) {
    return null;
  }
  return task.timer_mode === "planned"
    ? plannedFinish(task, snapshot)
    : task.timer_mode === "deadline"
      ? task.deadline
      : null;
}
