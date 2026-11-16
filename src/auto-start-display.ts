import type { Snapshot, Task } from "./contracts";

export function autoStartDisplay(task: Task, snapshot: Snapshot) {
  const result = (label: string, detail: string | null = null) => ({
    label,
    detail,
    warning: detail !== null,
  });
  if (!task.auto_start) return result("Off");
  if (snapshot.active?.activity.task_id === task.id)
    return result(
      snapshot.state.meta.recovery_required
        ? "Started · gap review"
        : "Running",
    );
  if (
    task.status === "done" ||
    task.status === "blocked" ||
    task.deleted_at != null
  )
    return result("No pending start");
  const skipped =
    task.auto_start_at == null
      ? [...snapshot.state.audit].reverse().find((event) => {
          if (event.kind !== "task_auto_start_skipped") return false;
          try {
            const after = JSON.parse(event.after) as Task;
            return after.id === task.id && after.version === task.version;
          } catch {
            return false;
          }
        })
      : undefined;
  if (skipped)
    return result(
      task.timer_mode === "deadline" &&
        task.deadline != null &&
        task.deadline <= snapshot.now
        ? "Skipped · deadline passed"
        : "Auto-start skipped",
      `${skipped.reason}. Use Schedule task to choose a future start and review its due time. Missed time has not been recorded.`,
    );
  if (task.timer_mode === "deadline" && task.deadline != null) {
    if (task.deadline <= snapshot.now)
      return result(
        "Deadline passed",
        "The auto-stop due time has passed. Use Schedule task to choose a future start and review extending Due by.",
      );
    if (task.auto_start_at != null && task.auto_start_at >= task.deadline)
      return result(
        "Blocked by deadline",
        "The scheduled start is at or after the auto-stop deadline. Auto-start will be skipped unless you revise Due by before it starts.",
      );
  }
  if (task.auto_start_at == null) return result("No pending start");
  if (task.auto_start_at <= snapshot.now && snapshot.active)
    return result("Waiting for current activity");
  return result(
    new Intl.DateTimeFormat("en", {
      timeZone: snapshot.state.meta.calendar.timezone,
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).format(task.auto_start_at),
  );
}
