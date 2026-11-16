import type { Project, Snapshot } from "./contracts";

export const weekdays = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
];
export const workTime = (minute: number) =>
  Number.isFinite(minute)
    ? `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`
    : "—";

export function projectHours(project: Project | undefined, snapshot: Snapshot) {
  const hours = project?.hours ?? snapshot.state.meta.calendar;
  const days =
    hours.workdays.length === 7
      ? "Every day"
      : hours.workdays.map((d) => weekdays[d - 1].slice(0, 3)).join(", ");
  return `${project?.hours ? "Project" : "Workspace"} · ${days} · ${workTime(hours.start_minute)}–${workTime(hours.end_minute)}${hours.end_minute < hours.start_minute ? " next day" : ""}`;
}
