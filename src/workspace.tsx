import { plannedFinish, timerLimit } from "./timer-limit";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from "react";
import {
  CalendarDays,
  Calendar,
  Clock,
  ChartNoAxesColumn,
  ChevronsUpDown,
  CircleCheck,
  PanelLeft,
  Pause,
  Maximize,
  CalendarPlus,
  Check,
  Circle,
  CircleDot,
  CirclePlay,
  FileText,
  Folder,
  FolderOpen,
  Forward,
  History,
  ListTodo,
  MoreHorizontal,
  PauseCircle,
  Play,
  Plug,
  Plus,
  RotateCcw,
  Search,
  Settings,
  Square,
  X,
  Zap,
} from "lucide-react";
import type {
  Action,
  Block,
  Project,
  Segment,
  Snapshot,
  Task,
} from "./contracts";
import { clock, duration, localDate, profilePreference } from "./api";
import { Dialog, Empty } from "./components";
import { SavedTaskImages } from "./TaskImages";
import { SidebarDisclosure } from "./SidebarDisclosure";
import { TaskMenuButton, type TaskMenuAnchor } from "./TaskMenu";
import { timerDisplay } from "./timer-display";
import {
  elapsedTime,
  needsManualResume,
  taskStartLabel,
  taskTime,
} from "./task-time";
import { ProjectMenu, type ProjectMode } from "./Projects";
import { projectHours } from "./project-hours";
import { autoStartDisplay } from "./auto-start-display";

export const navigation = [
  { name: "Day plan", icon: Calendar },
  { name: "Tasks", icon: ListTodo },
  { name: "Reports", icon: ChartNoAxesColumn },
  { name: "Activity", icon: History },
  { name: "Integrations", icon: Plug },
  { name: "Settings", icon: Settings },
] as const;
export type Page = (typeof navigation)[number]["name"];

function trackingTask(snapshot: Snapshot, task: Task) {
  return snapshot.active?.activity.task_id === task.id;
}

export type SidebarTaskGroup = {
  date: string;
  tasks: Task[];
};

export type SidebarTaskGroups = {
  scheduled: SidebarTaskGroup[];
  unscheduled: Task[];
  settled: Task[];
  settledScheduled: SidebarTaskGroup[];
  settledUnscheduled: Task[];
  unsettledScheduled: SidebarTaskGroup[];
  unsettledUnscheduled: SidebarTaskGroup[];
};

function taskOrder(a: Task, b: Task) {
  return (
    (a.planned_start ?? Infinity) - (b.planned_start ?? Infinity) ||
    a.order - b.order ||
    a.title.localeCompare(b.title)
  );
}

function taskWorkTimestamp(task: Task) {
  return task.planned_start ?? (task.created_at || task.estimate_at);
}

// The sidebar follows the timeline's accepted-plan/forecast fallback. A task
// with blocks on several days appears under its first remaining date only.
export function sidebarTaskGroups(
  snapshot: Snapshot,
  tasks: Task[],
  viewedDate: string,
): SidebarTaskGroups {
  const plan = snapshot.state.meta.plan;
  const blocksByTask = new Map<string, Block[]>();
  for (const block of plan) {
    const blocks = blocksByTask.get(block.task_id) ?? [];
    blocks.push(block);
    blocksByTask.set(block.task_id, blocks);
  }
  const scheduled = new Map<string, Task[]>();
  const settledScheduled = new Map<string, Task[]>();
  const unsettledScheduled = new Map<string, Task[]>();
  const unsettledUnscheduled = new Map<string, Task[]>();
  const unscheduled: Task[] = [];
  const settled: Task[] = [];
  const settledUnscheduled: Task[] = [];
  const timezone = snapshot.state.meta.calendar.timezone;
  const formatDate = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });

  for (const task of tasks) {
    if (task.deleted_at != null) continue;
    const blocks = blocksByTask.get(task.id) ?? [];
    const dates = blocks.map((block) => formatDate.format(block.start)).sort();
    const intendedDate = formatDate.format(taskWorkTimestamp(task));
    const nextDate = task.planned_start != null ? intendedDate : undefined;
    if (task.status === "done" || task.settled_at != null) {
      settled.push(task);
      const lastDate =
        dates.at(-1) ?? (task.planned_start != null ? intendedDate : undefined);
      if (lastDate) {
        const group = settledScheduled.get(lastDate) ?? [];
        group.push(task);
        settledScheduled.set(lastDate, group);
      } else {
        settledUnscheduled.push(task);
      }
    } else if (intendedDate < viewedDate) {
      const target =
        task.planned_start != null ? unsettledScheduled : unsettledUnscheduled;
      const group = target.get(intendedDate) ?? [];
      group.push(task);
      target.set(intendedDate, group);
    } else if (nextDate) {
      const group = scheduled.get(nextDate) ?? [];
      group.push(task);
      scheduled.set(nextDate, group);
    } else {
      unscheduled.push(task);
    }
  }

  return {
    scheduled: [...scheduled.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, group]) => ({ date, tasks: group.sort(taskOrder) })),
    unscheduled: unscheduled.sort(taskOrder),
    settled: settled.sort(taskOrder),
    settledScheduled: [...settledScheduled.entries()]
      .sort(([a], [b]) => b.localeCompare(a))
      .map(([date, group]) => ({ date, tasks: group.sort(taskOrder) })),
    settledUnscheduled: settledUnscheduled.sort(taskOrder),
    unsettledScheduled: [...unsettledScheduled.entries()]
      .sort(([a], [b]) => b.localeCompare(a))
      .map(([date, tasks]) => ({ date, tasks: tasks.sort(taskOrder) })),
    unsettledUnscheduled: [...unsettledUnscheduled.entries()]
      .sort(([a], [b]) => b.localeCompare(a))
      .map(([date, tasks]) => ({ date, tasks: tasks.sort(taskOrder) })),
  };
}

export function sidebarDateLabel(date: string, viewedDate: string) {
  const formatted = new Intl.DateTimeFormat("en", {
    timeZone: "UTC",
    weekday: "short",
    month: "short",
    day: "numeric",
  }).format(new Date(`${date}T12:00:00Z`));
  return date === viewedDate ? `Selected · ${formatted}` : formatted;
}

function TaskTimerButton({
  snapshot,
  task,
  start,
  stop,
  busy,
  iconOnly = false,
  className = "",
  labelSuffix = "",
}: {
  snapshot: Snapshot;
  task: Task;
  start: (task: Task) => void;
  stop: () => void;
  busy: boolean;
  iconOnly?: boolean;
  className?: string;
  labelSuffix?: string;
}) {
  const running = trackingTask(snapshot, task);
  const verb = running ? "Stop" : taskStartLabel(task, snapshot);
  const label = `${verb} ${task.title}${labelSuffix}`;
  const manualResume = !running && needsManualResume(task, snapshot);
  const waiting =
    !running &&
    snapshot.active !== null &&
    (manualResume || snapshot.state.meta.paused_task_ids.includes(task.id));
  const needsSchedule =
    !running &&
    !manualResume &&
    task.timer_mode === "planned" &&
    (timerLimit(task, snapshot) ?? 0) <= Math.max(snapshot.now, Date.now());
  return (
    <button
      className={`${iconOnly ? "icon-button" : "button"} task-timer-action ${running ? "is-running" : ""} ${className}`}
      aria-label={iconOnly ? label : undefined}
      title={
        waiting
          ? "Pause or stop the running activity first"
          : needsSchedule
            ? "Schedule a future planned finish before starting this task"
            : manualResume
              ? "Resume with manual stop for this session"
              : label
      }
      disabled={
        waiting ||
        needsSchedule ||
        busy ||
        snapshot.state.meta.recovery_required ||
        (!running &&
          (task.status === "blocked" ||
            task.status === "done" ||
            task.deleted_at != null ||
            task.settled_at != null))
      }
      onClick={() => (running ? stop() : start(task))}
    >
      {running ? (
        <Square size={13} />
      ) : verb === "Resume" ? (
        <CirclePlay size={13} />
      ) : (
        <Play size={13} />
      )}
      {!iconOnly && `${verb} task`}
    </button>
  );
}

function TaskTimeReadout({
  snapshot,
  task,
  now,
}: {
  snapshot: Snapshot;
  task: Task;
  now: number;
}) {
  const time = taskTime(task, snapshot, now);
  return (
    <div
      className="task-time-readout"
      title="Total across all dates. Breaks, recovery and unreviewed gaps are excluded."
    >
      <time className="mono" aria-label={`Total time spent on ${task.title}`}>
        {elapsedTime(time.totalMillis)}
      </time>
      {time.display && (
        <small
          className={time.display.running ? "tracking-status" : "warning-text"}
        >
          {time.display.running
            ? "Session"
            : time.display.gap
              ? "Gap review"
              : "Stopping"}
          {" · "}
          <time
            className="mono"
            aria-label={`Current session for ${task.title}`}
          >
            {elapsedTime(time.sessionMillis)}
          </time>
        </small>
      )}
      {time.approximateMillis > 0 && (
        <small className="warning-text">
          Includes {elapsedTime(time.approximateMillis)} approximate
        </small>
      )}
    </div>
  );
}

function SidebarTask({
  snapshot,
  now,
  task,
  selected,
  select,
  start,
  stop,
  busy,
  menuTaskId,
  showTaskMenu,
}: {
  snapshot: Snapshot;
  now: number;
  task: Task;
  selected: string | null;
  select: (task: Task) => void;
  start: (task: Task) => void;
  stop: () => void;
  busy: boolean;
  menuTaskId?: string;
  showTaskMenu: (anchor: TaskMenuAnchor | null) => void;
}) {
  const active = snapshot.active;
  const time = taskTime(task, snapshot, now);
  return (
    <div
      className={`tree-task ${selected === task.id ? "selected" : ""}`}
      data-task-id={task.id}
    >
      <div className="tree-task-copy">
        <button
          className="tree-task-title"
          aria-label={task.title}
          aria-pressed={selected === task.id}
          onClick={() => select(task)}
          title={task.title}
        >
          {task.status === "done" ? (
            <Check size={13} />
          ) : active?.activity.task_id === task.id ? (
            snapshot.state.meta.recovery_required ? (
              <PauseCircle size={13} />
            ) : (
              <CircleDot size={13} />
            )
          ) : (
            <Circle size={13} />
          )}
          <span>{task.title}</span>
        </button>
        {(time.totalMillis > 0 || time.display) && (
          <div className="tree-task-time">
            <TaskTimeReadout snapshot={snapshot} task={task} now={now} />
          </div>
        )}
      </div>
      {task.status !== "done" && task.status !== "blocked" && (
        <TaskTimerButton
          snapshot={snapshot}
          task={task}
          start={start}
          stop={stop}
          busy={busy}
          iconOnly
          className="tree-task-start"
        />
      )}
      <TaskMenuButton
        task={task}
        busy={busy || snapshot.state.meta.recovery_required}
        open={menuTaskId === task.id}
        show={showTaskMenu}
      />
    </div>
  );
}

export const boardTaskDragType = "application/x-open-work-task";

export type BoardDestination = "backlog" | "later" | { day: string };

function compactDuration(seconds: number) {
  return duration(seconds).replace(/ 00m$/, "");
}

export function DayBoard({
  projectId,
  projectChip,
  now,
  goTo,
  toggleDone,
  dateInput,
  overdue,
  snapshot,
  tomorrow,
  date,
  nextDate,
  controls,
  create,
  select,
  selected,
  start,
  stop,
  busy,
  moveTask,
}: {
  projectId?: string;
  projectChip?: ReactNode;
  snapshot: Snapshot;
  overdue: ReadonlyMap<string, string>;
  tomorrow?: Pick<Snapshot, "view_start" | "view_end">;
  date: string;
  nextDate: string;
  now: number;
  goTo: (date: string) => void;
  toggleDone: (task: Task) => void;
  dateInput: ReactNode;
  controls: ReactNode;
  create: (date: string) => void;
  select: (task: Task) => void;
  selected?: string;
  start: (task: Task) => void;
  stop: () => void;
  busy: boolean;
  moveTask: (task: Task, destination: BoardDestination) => Promise<void>;
}) {
  const { state } = snapshot;
  const timezone = state.meta.calendar.timezone;
  const today = localDate(snapshot.now, timezone);
  const [dragged, setDragged] = useState<{
    task: Task;
    sourceDay: string | null;
  } | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const [reviewingDrop, setReviewingDrop] = useState(false);
  const projects = useMemo(
    () =>
      new Map(
        state.projects
          .filter((p) => !p.archived && (!projectId || p.id === projectId))
          .map((p) => [p.id, p]),
      ),
    [state.projects, projectId],
  );
  const forecasts = useMemo(
    () => new Map(snapshot.forecast.forecasts.map((f) => [f.task_id, f])),
    [snapshot.forecast.forecasts],
  );
  const blocksByTask = useMemo(() => {
    const accepted = new Map<string, Block[]>();
    for (const block of state.meta.plan) {
      const group = accepted.get(block.task_id) ?? [];
      group.push(block);
      accepted.set(block.task_id, group);
    }
    return accepted;
  }, [state.meta.plan]);
  const unbooked = useMemo(
    () =>
      state.tasks
        .filter((task) => {
          const blocks = blocksByTask.get(task.id) ?? [];
          return (
            task.deleted_at === null &&
            projects.has(task.project_id) &&
            task.status !== "done" &&
            task.settled_at === null &&
            (!blocks.length ||
              (task.planned_start === null &&
                !blocks.some((block) => block.end > snapshot.now)))
          );
        })
        .sort(taskOrder),
    [blocksByTask, projects, snapshot.now, state.tasks],
  );
  const visibleUnbooked = unbooked.filter((task) => {
    const workAt = taskWorkTimestamp(task);
    return task.planned_start === null
      ? workAt < snapshot.view_end
      : workAt >= snapshot.view_start;
  });
  const backlog = visibleUnbooked.filter((task) => !task.later);
  const later = visibleUnbooked.filter((task) => task.later);
  const days = useMemo(() => {
    const unbookedIds = new Set(unbooked.map((task) => task.id));
    const dateFormat = new Intl.DateTimeFormat("en-CA", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
    return [
      { date, range: snapshot },
      { date: nextDate, range: tomorrow },
    ].map(({ date: day, range }) => {
      const planned: { task: Task; first: Block; seconds: number }[] = [];
      const moved: { task: Task; start: number; destination: string }[] = [];
      const completed: Task[] = [];
      for (const task of state.tasks) {
        if (
          task.deleted_at !== null ||
          !projects.has(task.project_id) ||
          unbookedIds.has(task.id)
        )
          continue;
        const blocks = blocksByTask.get(task.id) ?? [];
        const plannedStart = task.planned_start;
        const dayBlocks = range
          ? blocks.filter(
              (block) =>
                block.start < range.view_end && block.end > range.view_start,
            )
          : [];
        // A cross-day move leaves elapsed bookings in the plan. Show one
        // reference on the source day without booking the time a second time.
        if (
          range &&
          plannedStart !== null &&
          plannedStart >= range.view_end &&
          dayBlocks.length &&
          dayBlocks.every((block) => block.end <= snapshot.now)
        ) {
          moved.push({
            task,
            start: Math.max(
              range.view_start,
              Math.min(...dayBlocks.map((block) => block.start)),
            ),
            destination: dateFormat.format(plannedStart),
          });
          continue;
        }
        const historyEnd =
          task.status !== "done" &&
          plannedStart !== null &&
          blocks.some((block) => block.start >= plannedStart)
            ? Math.min(plannedStart, snapshot.now)
            : null;
        const within =
          historyEnd === null
            ? dayBlocks
            : dayBlocks.filter((block) => block.end > historyEnd);
        const first = within.reduce<Block | undefined>(
          (earlier, block) =>
            !earlier || block.start < earlier.start ? block : earlier,
          undefined,
        );
        if (first && range) {
          const seconds = within.reduce(
            (sum, block) =>
              sum +
              (Math.min(block.end, range.view_end) -
                Math.max(block.start, range.view_start)) /
                1000,
            0,
          );
          planned.push({ task, first, seconds });
        } else if (task.status === "done" || task.settled_at !== null) {
          if (
            task.settled_at !== null &&
            dateFormat.format(task.settled_at) === day
          )
            completed.push(task);
        }
      }
      planned.sort(
        (a, b) =>
          Number(trackingTask(snapshot, b.task)) -
            Number(trackingTask(snapshot, a.task)) ||
          Number(a.task.status === "done") - Number(b.task.status === "done") ||
          a.first.start - b.first.start ||
          taskOrder(a.task, b.task),
      );
      moved.sort((a, b) => a.start - b.start);
      const workload = planned
        .filter(({ task }) => task.status !== "done")
        .reduce((sum, { seconds }) => sum + seconds, 0);
      return {
        day,
        range,
        planned,
        moved,
        completed,
        workload,
      };
    });
  }, [
    unbooked,
    blocksByTask,
    date,
    nextDate,
    projects,
    snapshot,
    state.tasks,
    timezone,
    tomorrow,
  ]);
  const canUnschedule =
    dragged?.sourceDay && !trackingTask(snapshot, dragged.task);
  function dropZone(destination: BoardDestination, className = "") {
    const key = typeof destination === "string" ? destination : destination.day;
    const canDrop =
      dragged &&
      !busy &&
      !reviewingDrop &&
      (typeof destination === "string"
        ? !trackingTask(snapshot, dragged.task) &&
          (destination === "later"
            ? !dragged.task.later
            : dragged.sourceDay !== null || dragged.task.later)
        : destination.day >= today &&
          destination.day !== dragged.sourceDay &&
          dragged.task.status !== "blocked");
    const accepts = (event: DragEvent<HTMLElement>) =>
      canDrop && event.dataTransfer.types.includes(boardTaskDragType);
    return {
      className: `board-drop ${className}${dropTarget === key ? " drop-target" : ""}`,
      onDragOver(event: DragEvent<HTMLElement>) {
        if (!accepts(event)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
        setDropTarget(key);
      },
      onDragLeave(event: DragEvent<HTMLElement>) {
        if (
          event.relatedTarget instanceof Node &&
          event.currentTarget.contains(event.relatedTarget)
        )
          return;
        setDropTarget((current) => (current === key ? null : current));
      },
      onDrop(event: DragEvent<HTMLElement>) {
        if (!dragged || !accepts(event)) return;
        event.preventDefault();
        setDropTarget(null);
        setDragged(null);
        setReviewingDrop(true);
        void moveTask(dragged.task, destination).finally(() =>
          setReviewingDrop(false),
        );
      },
    };
  }
  return (
    <section className="day-board" aria-label="Tasks by day">
      {days.map(({ day, range, planned, moved, completed, workload }, i) => {
        const dayLabel = new Intl.DateTimeFormat("en", {
          weekday: "long",
          timeZone: "UTC",
        }).format(new Date(day + "T12:00:00Z"));
        const title =
          day === today
            ? "Today"
            : i === 1 && date === today
              ? "Tomorrow"
              : dayLabel;
        function row(task: Task, first?: Block, seconds?: number) {
          const project = projects.get(task.project_id)!;
          const overdueBy = first && overdue.get(task.id);
          const running = trackingTask(snapshot, task);
          const done = task.status === "done";
          const pausedToday =
            day === today &&
            state.meta.paused_task_ids.includes(task.id) &&
            (snapshot.task_times[task.id]?.today_millis ?? 0) > 0;
          const time =
            running || pausedToday ? taskTime(task, snapshot, now) : null;
          const plannedSeconds =
            seconds ??
            forecasts.get(task.id)?.remaining_seconds ??
            task.estimate_seconds;
          const progress =
            time && plannedSeconds > 0
              ? Math.min(
                  100,
                  (time.todayMillis / (plannedSeconds * 1000)) * 100,
                )
              : 0;
          const canDrag =
            !busy &&
            !reviewingDrop &&
            !state.meta.recovery_required &&
            (!running ||
              (snapshot.active?.activity.category === "focus" &&
                snapshot.active.interruption_id === null)) &&
            !done &&
            task.settled_at === null &&
            (task.status !== "blocked" ||
              (!first && task.planned_start === null));
          return (
            <div
              key={task.id}
              className={`board-task ${running ? "tracking" : ""} ${done ? "done" : ""}`}
              data-task-id={task.id}
              data-task-date={day}
              draggable={canDrag}
              onDragStart={(event) => {
                event.dataTransfer.setData(
                  boardTaskDragType,
                  JSON.stringify({ taskId: task.id, blockId: first?.id }),
                );
                event.dataTransfer.effectAllowed = "move";
                setDragged({ task, sourceDay: first ? day : null });
              }}
              onDragEnd={() => {
                setDragged(null);
                setDropTarget(null);
              }}
            >
              <button
                className="board-check"
                aria-label={`${done ? "Reopen" : "Complete"} ${task.title}`}
                title={done ? "Reopen task" : "Complete task"}
                disabled={busy || state.meta.recovery_required}
                onClick={() => toggleDone(task)}
              >
                {done ? (
                  <Check size={13} />
                ) : running ? (
                  <span className="pulse" />
                ) : null}
              </button>
              <button
                className="board-task-summary"
                aria-label={`Open ${task.title} details`}
                aria-pressed={selected === task.id}
                onClick={() => select(task)}
              >
                <strong>
                  {task.title}
                  {time && (
                    <time
                      className="mono"
                      aria-label={`Time today for ${task.title}`}
                      title={
                        running
                          ? `Today · Current session ${elapsedTime(time.sessionMillis)}`
                          : "Today · Paused"
                      }
                    >
                      {elapsedTime(time.todayMillis)}
                    </time>
                  )}
                </strong>
                <small>
                  {first && range && (
                    <time>
                      {clock(Math.max(first.start, range.view_start), timezone)}
                    </time>
                  )}
                  <span className="board-project">
                    <i style={{ background: project.color }} />
                    {project.name}
                  </span>
                  <time>{compactDuration(plannedSeconds)}</time>
                  {overdueBy && (
                    <span className="overdue-badge">{overdueBy} overdue</span>
                  )}
                </small>
                {time && plannedSeconds > 0 && (
                  <span className="board-progress" aria-hidden="true">
                    <span style={{ width: `${progress}%` }} />
                  </span>
                )}
              </button>
              {!done && (
                <TaskTimerButton
                  snapshot={snapshot}
                  task={task}
                  start={start}
                  stop={stop}
                  busy={busy}
                  labelSuffix=" on day board"
                  iconOnly
                />
              )}
            </div>
          );
        }
        const emptyNext =
          i === 1 &&
          !!range &&
          !planned.length &&
          !moved.length &&
          !completed.length;
        return (
          <section className="board-day" aria-label={title} key={day}>
            <header {...dropZone({ day }, "board-day-heading")}>
              <div className="board-date-title">
                {i === 0 ? (
                  <div className="board-title-line">
                    <h1>{title}</h1>
                    {projectChip}
                  </div>
                ) : (
                  <h2>
                    <button onClick={() => goTo(day)}>{title}</button>
                  </h2>
                )}
                <div className="board-date-meta">
                  <span className="board-date">
                    <time dateTime={day}>{sidebarDateLabel(day, "")}</time>
                    {i === 0 && dateInput}
                  </span>
                  {workload > 0 && (
                    <span>
                      {" "}
                      · <strong>{compactDuration(workload)} planned</strong>
                    </span>
                  )}
                </div>
              </div>
              {i === 0 && controls}
            </header>
            <div {...dropZone({ day }, "board-bookings")}>
              <div className={emptyNext ? "empty-next" : "board-panel"}>
                {emptyNext ? (
                  <>
                    <span className="calendar-well">
                      <CalendarDays size={17} />
                    </span>
                    Nothing planned yet
                  </>
                ) : (
                  <div className="board-task-list">
                    {planned.map(({ task, first, seconds }) =>
                      row(task, first, seconds),
                    )}
                    {moved.map(({ task, start, destination }) => {
                      const label = `Moved to ${sidebarDateLabel(destination, "")}`;
                      return (
                        <button
                          key={task.id}
                          className="board-task board-moved"
                          data-task-id={task.id}
                          data-moved-from={day}
                          aria-label={`Open ${task.title} details, ${label}`}
                          onClick={() => select(task)}
                        >
                          <span className="board-check" aria-hidden="true" />
                          <span className="board-task-summary">
                            <strong>{task.title}</strong>
                            <small>
                              <time>{clock(start, timezone)}</time>
                              <span className="board-move-label">
                                <Forward size={12} aria-hidden="true" />
                                <time dateTime={destination}>{label}</time>
                              </span>
                            </small>
                          </span>
                        </button>
                      );
                    })}
                    {completed.map((task) => row(task))}
                  </div>
                )}
                <button
                  className={emptyNext ? "button" : "text-button board-add"}
                  aria-label={`Add task for ${title}`}
                  onClick={() => create(day)}
                >
                  <Plus size={14} /> Add task
                </button>
              </div>
            </div>
            {i === 0 &&
              (backlog.length > 0 || later.length > 0 || canUnschedule) && (
                <section className="board-unscheduled" aria-label="Unscheduled">
                  <div {...dropZone("backlog")}>
                    {backlog.length === 0 ? (
                      <h2 className="board-drop-empty">
                        Unscheduled
                        {canUnschedule && <small>Drop to unschedule</small>}
                      </h2>
                    ) : (
                      <SidebarDisclosure
                        label={`Unscheduled, ${backlog.length} tasks`}
                        preference="board.unscheduled"
                        search=""
                        title={
                          <>
                            <span role="heading" aria-level={2}>
                              Unscheduled
                            </span>{" "}
                            <small>{backlog.length}</small>
                          </>
                        }
                      >
                        <div className="board-task-list">
                          {backlog.map((task) => row(task))}
                        </div>
                      </SidebarDisclosure>
                    )}
                  </div>
                </section>
              )}
            {i === 0 && (
              <section {...dropZone("later", "board-later")} aria-label="Later">
                <SidebarDisclosure
                  label={`Later, ${later.length} ${later.length === 1 ? "task" : "tasks"}`}
                  preference="board.later"
                  defaultOpen={false}
                  search=""
                  title={
                    <>
                      Later <small>{later.length}</small>
                    </>
                  }
                >
                  {later.length ? (
                    <div className="board-task-list">
                      {later.map((task) => row(task))}
                    </div>
                  ) : (
                    <p className="board-drop-empty">
                      Drag tasks here to set them aside.
                    </p>
                  )}
                </SidebarDisclosure>
              </section>
            )}
          </section>
        );
      })}
    </section>
  );
}

export function Sidebar({
  toggleSidebar,
  commands,
  profileName,
  openProfiles,
  accountName,
  saving,
  snapshot,
  now,
  page,
  navigate,
  selected,
  select,
  projectFilter,
  project,
  searchedTasks,
  filter,
  setFilter,
  createProject,
  manageProjects,
  editProject,
  start,
  stop,
  busy,
  demo,
  date,
  menuTaskId,
  showTaskMenu,
}: {
  snapshot: Snapshot;
  now: number;
  page: Page;
  toggleSidebar: () => void;
  commands: () => void;
  profileName: string;
  openProfiles: () => void;
  accountName?: string;
  saving: boolean;
  navigate: (page: Page) => void;
  selected: string | null;
  select: (task: Task) => void;
  projectFilter: string | null;
  project: (id: string | null) => void;
  searchedTasks: Task[];
  filter: string;
  setFilter: (value: string) => void;
  createProject: () => void;
  manageProjects: () => void;
  editProject: (project: Project, mode: ProjectMode) => void;
  start: (task: Task) => void;
  stop: () => void;
  busy: boolean;
  demo: () => void;
  date: string;
  menuTaskId?: string;
  showTaskMenu: (anchor: TaskMenuAnchor | null) => void;
}) {
  const { state } = snapshot;
  const query = filter.trim();
  // Limit sidebar shortcuts without limiting project counts or filters.
  const groups = sidebarTaskGroups(snapshot, searchedTasks.slice(0, 100), date);
  const projectCounts = new Map<string, number>();
  for (const task of searchedTasks) {
    if (
      !query &&
      (task.status === "done" ||
        task.settled_at != null ||
        taskWorkTimestamp(task) < snapshot.view_start)
    )
      continue;
    projectCounts.set(
      task.project_id,
      (projectCounts.get(task.project_id) ?? 0) + 1,
    );
  }
  const projects = state.projects.filter((p) => !p.archived);
  const searchResults = query
    ? [
        ...groups.scheduled.flatMap((g) => g.tasks),
        ...groups.unscheduled,
      ].filter((t) => !projectFilter || t.project_id === projectFilter)
    : [];
  const unsettledTasks = [
    ...groups.unsettledScheduled,
    ...groups.unsettledUnscheduled,
  ].flatMap((g) => g.tasks);
  const [expandedProject, setExpandedProject] = useState<
    string | null | undefined
  >(() => {
    try {
      const saved = localStorage.getItem(
        profilePreference("sidebar.open-project"),
      );
      const value: unknown = saved === null ? undefined : JSON.parse(saved);
      return value === null || typeof value === "string" ? value : undefined;
    } catch {
      return undefined;
    }
  });
  const [temporaryExpansion, setTemporaryExpansion] = useState<{
    query: string;
    filter: string | null;
    project: string | null;
  } | null>(null);
  // Filtering the table should never expand a sidebar group automatically.
  let openProject = expandedProject;
  if (query || projectFilter) {
    openProject = null;
    if (!projectFilter && !searchResults.length) {
      const matches = unsettledTasks.length ? unsettledTasks : groups.settled;
      const first = projects.find((p) =>
        matches.some((t) => t.project_id === p.id),
      );
      if (first)
        openProject = `${unsettledTasks.length ? "unsettled" : "settled"}.${first.id}`;
    }
    if (
      temporaryExpansion?.query === query &&
      temporaryExpansion.filter === projectFilter
    )
      openProject = temporaryExpansion.project;
  }
  useEffect(() => {
    if (expandedProject === undefined) return;
    try {
      localStorage.setItem(
        profilePreference("sidebar.open-project"),
        JSON.stringify(expandedProject),
      );
    } catch {
      /* Project toggles still work without local storage. */
    }
  }, [expandedProject]);
  const taskRow = (task: Task) => (
    <SidebarTask
      key={task.id}
      snapshot={snapshot}
      now={now}
      task={task}
      selected={selected}
      select={select}
      start={start}
      stop={stop}
      busy={busy}
      menuTaskId={menuTaskId}
      showTaskMenu={showTaskMenu}
    />
  );
  const projectTitle = (item: Project, count: number) => {
    const Icon = projectFilter === item.id ? FolderOpen : Folder;
    return (
      <>
        <Icon size={17} style={{ color: item.color }} />
        <span title={item.name}>{item.name}</span>
        <small>{count}</small>
      </>
    );
  };
  const projectMenu = (item: Project) => (
    <ProjectMenu
      project={item}
      busy={busy || state.meta.recovery_required}
      edit={editProject}
    />
  );
  const projectRow = (item: Project) => {
    const count = projectCounts.get(item.id) ?? 0;
    const selectedProject = projectFilter === item.id;
    if (query && !count && !selectedProject) return null;
    return (
      <section
        key={item.id}
        className="project-filter-row"
        aria-label={`${item.name} project`}
      >
        <button
          className={`nav-item ${selectedProject ? "selected" : ""}`}
          aria-label={`Show ${item.name} tasks`}
          aria-pressed={selectedProject}
          onClick={() => {
            setTemporaryExpansion(null);
            project(selectedProject ? null : item.id);
          }}
        >
          {projectTitle(item, count)}
        </button>
        <span className="sidebar-project-actions">{projectMenu(item)}</span>
      </section>
    );
  };
  const historyProject = (
    item: Project,
    scheduledGroups: SidebarTaskGroup[],
    unscheduledTasks: Task[],
    scope: "settled" | "unsettled",
    unscheduledDateGroups: SidebarTaskGroup[] = [],
  ) => {
    const scheduled = scheduledGroups
      .map((group) => ({
        ...group,
        tasks: group.tasks.filter((task) => task.project_id === item.id),
      }))
      .filter((group) => group.tasks.length > 0);
    const unscheduled = unscheduledTasks.filter(
      (task) => task.project_id === item.id,
    );
    const unscheduledDates = unscheduledDateGroups
      .map((group) => ({
        ...group,
        tasks: group.tasks.filter((task) => task.project_id === item.id),
      }))
      .filter((group) => group.tasks.length);
    const scheduledCount = scheduled.reduce(
      (sum, group) => sum + group.tasks.length,
      0,
    );
    const unscheduledCount =
      unscheduled.length +
      unscheduledDates.reduce((sum, group) => sum + group.tasks.length, 0);
    const count = scheduledCount + unscheduledCount;
    if (!count) return null;
    const preference = `${scope}.${item.id}`;
    return (
      <section
        key={item.id}
        className="sidebar-project"
        aria-label={`${scope === "settled" ? "Settled " : "Unsettled "}${item.name} project`}
      >
        <SidebarDisclosure
          label={`${item.name} project`}
          preference={preference}
          search={query}
          expanded={openProject === preference}
          onExpandedChange={(expanded) =>
            query || projectFilter
              ? setTemporaryExpansion({
                  query,
                  filter: projectFilter,
                  project: expanded ? preference : null,
                })
              : setExpandedProject(expanded ? preference : null)
          }
          className={`project-disclosure ${projectFilter === item.id ? "selected" : ""}`}
          title={projectTitle(item, count)}
          action={
            <>
              <button
                className="icon-button project-filter-action"
                aria-label={`Show all ${item.name} tasks`}
                title={`Show ${item.name} tasks`}
                onClick={() => project(item.id)}
              >
                <ListTodo size={13} />
              </button>
              {projectMenu(item)}
            </>
          }
        >
          <SidebarDisclosure
            label="Scheduled"
            preference={`${preference}.scheduled`}
            search={filter.trim()}
            className="task-section-disclosure"
            title={
              <>
                <CalendarDays size={12} />
                <span>Scheduled</span>
                <small>{scheduledCount}</small>
              </>
            }
          >
            {scheduled.map((group) => (
              <div className="sidebar-date-group" key={group.date}>
                <h3 className="sidebar-date-heading">
                  <span>{sidebarDateLabel(group.date, date)}</span>
                  <i aria-hidden="true" />
                  <small>{group.tasks.length}</small>
                </h3>
                {group.tasks.map(taskRow)}
              </div>
            ))}
            {scheduledCount === 0 && (
              <p className="sidebar-empty">No scheduled tasks</p>
            )}
          </SidebarDisclosure>
          {unscheduledCount > 0 && (
            <SidebarDisclosure
              label="Unscheduled"
              preference={`${preference}.unscheduled`}
              defaultOpen={false}
              search={filter.trim()}
              className="task-section-disclosure"
              title={
                <>
                  <CalendarPlus size={12} />
                  <span>Unscheduled</span>
                  <small>{unscheduledCount}</small>
                </>
              }
            >
              {unscheduled.map(taskRow)}
              {unscheduledDates.map((group) => (
                <div className="sidebar-date-group" key={group.date}>
                  <h3 className="sidebar-date-heading">
                    <span>{sidebarDateLabel(group.date, "")}</span>
                    <i aria-hidden="true" />
                    <small>{group.tasks.length}</small>
                  </h3>
                  {group.tasks.map(taskRow)}
                </div>
              ))}
            </SidebarDisclosure>
          )}
        </SidebarDisclosure>
      </section>
    );
  };
  const initials = profileName
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => Array.from(word)[0])
    .join("")
    .toUpperCase();
  return (
    <aside className="workspace-sidebar" aria-label="Workspace navigation">
      <div className="sidebar-brand">
        <svg
          width="31"
          height="31"
          viewBox="0 0 32 32"
          fill="var(--logo)"
          aria-hidden="true"
        >
          <path d="M1 18 10 3h7L5 24zM7 27 21 3h7L13 29H8zM17 29l12-21 3 6-9 15z" />
        </svg>
        Open Work
        <button
          className="icon-button"
          title="Hide sidebar (Ctrl+B)"
          aria-label="Hide sidebar"
          onClick={toggleSidebar}
        >
          <PanelLeft size={18} />
        </button>
      </div>
      <div className="sidebar-search">
        <Search size={16} />
        <input
          aria-label="Find a task"
          placeholder="Search"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
        <button
          className="command-trigger"
          aria-label="Find a task or command"
          title="Find a task or command (Ctrl+K)"
          onClick={commands}
        >
          <kbd>Ctrl K</kbd>
        </button>
      </div>
      {searchResults.length > 0 && (
        <section className="sidebar-search-results" aria-label="Matching tasks">
          {searchResults.map(taskRow)}
        </section>
      )}
      <nav aria-label="Workspace views">
        {navigation.slice(0, 4).map(({ name, icon: Icon }) => (
          <button
            key={name}
            className={`nav-item ${page === name ? "selected" : ""}`}
            aria-label={
              name === "Day plan" || name === "Tasks" ? name : undefined
            }
            aria-current={page === name ? "page" : undefined}
            onClick={() => navigate(name)}
          >
            <Icon size={18} />
            <span>
              {name === "Day plan"
                ? "Today"
                : name === "Tasks"
                  ? "All tasks"
                  : name}
            </span>
            {name === "Tasks" && (
              <small>
                {
                  state.tasks.filter(
                    (t) =>
                      (!projectFilter || t.project_id === projectFilter) &&
                      t.status !== "done" &&
                      t.deleted_at == null &&
                      state.projects.some(
                        (p) => p.id === t.project_id && !p.archived,
                      ),
                  ).length
                }
              </small>
            )}
          </button>
        ))}
      </nav>
      <div className="sidebar-section-title">
        <span>Projects</span>
        <div>
          <button
            className="icon-button project-manage"
            aria-label="Manage projects"
            title="Manage projects"
            onClick={manageProjects}
          >
            <Settings size={14} />
          </button>
          <button
            className="icon-button"
            aria-label="Add project"
            title="Add project"
            onClick={createProject}
          >
            <Plus size={18} />
          </button>
        </div>
      </div>
      <div className="project-tree">
        {projects.map(projectRow)}
        {state.projects.length === 0 && (
          <button className="text-button" onClick={createProject}>
            <Plus size={14} />
            Create a project
          </button>
        )}
        {query && searchedTasks.length > 100 && (
          <p className="hint">Sidebar shows the first 100 matches.</p>
        )}
        {state.tasks.length === 0 && (
          <button className="example-button" onClick={demo}>
            Explore an example day
          </button>
        )}
      </div>
      <div className="sidebar-history">
        <div className="sidebar-section-title">Time logs</div>
        <section
          className="settled-section unsettled-section"
          aria-label="Unsettled tasks"
        >
          <SidebarDisclosure
            label="Unsettled"
            preference="history.unsettled"
            defaultOpen={false}
            search={query}
            className="history-disclosure"
            title={
              <>
                <Clock size={18} />
                <span>Unsettled</span>
                <small>
                  {[
                    ...groups.unsettledScheduled,
                    ...groups.unsettledUnscheduled,
                  ].reduce((sum, group) => sum + group.tasks.length, 0)}
                </small>
              </>
            }
          >
            {!unsettledTasks.length && <p>No unsettled tasks</p>}
            {projects.map((p) =>
              historyProject(
                p,
                groups.unsettledScheduled,
                [],
                "unsettled",
                groups.unsettledUnscheduled,
              ),
            )}
          </SidebarDisclosure>
        </section>
        <section className="settled-section" aria-label="Settled tasks">
          <SidebarDisclosure
            label="Settled"
            preference="history.settled"
            defaultOpen={false}
            search={query}
            className="history-disclosure"
            title={
              <>
                <CircleCheck size={18} />
                <span>Settled</span>
                <small>{groups.settled.length}</small>
              </>
            }
          >
            {!groups.settled.length && <p>No settled tasks</p>}
            {projects.map((project) =>
              historyProject(
                project,
                groups.settledScheduled,
                groups.settledUnscheduled,
                "settled",
              ),
            )}
          </SidebarDisclosure>
        </section>
      </div>
      <nav className="sidebar-utilities" aria-label="Workspace tools">
        <button
          className={`nav-item ${page === "Settings" ? "selected" : ""}`}
          onClick={() => navigate("Settings")}
        >
          <Settings size={18} />
          <span>Settings</span>
        </button>
        <div className="profile-footer">
          <button
            className="sidebar-profile"
            onClick={openProfiles}
            title={`Switch profile · ${profileName}`}
            aria-label={`Switch profile · ${profileName}`}
            aria-haspopup="dialog"
          >
            <span className="avatar">{initials}</span>
            <span className="profile-name">
              <strong>{profileName}</strong>
              <small>
                <i />
                {saving ? "Saving…" : "Saved locally"}
              </small>
            </span>
            <ChevronsUpDown size={15} />
          </button>
          <button
            className={`icon-button profile-integrations ${page === "Integrations" ? "selected" : ""}`}
            onClick={() => navigate("Integrations")}
            title={
              accountName ? `Integrations · ${accountName}` : "Integrations"
            }
            aria-label="Integrations"
          >
            <Plug size={16} />
          </button>
        </div>
      </nav>
    </aside>
  );
}

export function PaneDivider({
  side,
  value,
  min,
  max,
  change,
}: {
  side: "sidebar" | "inspector";
  value: number;
  min: number;
  max: number;
  change: (width: number) => void;
}) {
  const drag = useRef<{ x: number; value: number } | null>(null);
  const update = (next: number) =>
    change(Math.max(min, Math.min(max, Math.round(next))));
  function begin(e: PointerEvent<HTMLDivElement>) {
    if (e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, value };
  }
  function key(e: KeyboardEvent<HTMLDivElement>) {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
    e.preventDefault();
    const direction = side === "sidebar" ? 1 : -1;
    update(
      e.key === "Home"
        ? min
        : e.key === "End"
          ? max
          : value + (e.key === "ArrowRight" ? 8 : -8) * direction,
    );
  }
  return (
    <div
      role="separator"
      tabIndex={0}
      aria-label={`Resize ${side}`}
      aria-orientation="vertical"
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={value}
      className="pane-divider"
      onPointerDown={begin}
      onPointerMove={(e) => {
        if (drag.current)
          update(
            drag.current.value +
              (e.clientX - drag.current.x) * (side === "sidebar" ? 1 : -1),
          );
      }}
      onPointerUp={() => {
        drag.current = null;
      }}
      onPointerCancel={() => {
        drag.current = null;
      }}
      onKeyDown={key}
    />
  );
}

function dateTime(at: number | null, timezone: string, seconds = false) {
  return at === null
    ? "Not set"
    : new Intl.DateTimeFormat("en", {
        timeZone: timezone,
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        second: seconds ? "2-digit" : undefined,
        hourCycle: "h23",
      }).format(at);
}
function signed(seconds: number) {
  return `${seconds < 0 ? "−" : seconds > 0 ? "+" : ""}${Math.abs(seconds) < 60 ? `${Math.abs(seconds)}s` : duration(Math.abs(seconds))}`;
}
function scheduledStart(snapshot: Snapshot, task: Task) {
  const blocks = snapshot.state.meta.plan.filter(
    (block) => block.task_id === task.id,
  );
  return blocks.length ? Math.min(...blocks.map((block) => block.start)) : null;
}

export function TaskInspector({
  overdue,
  snapshot,
  now,
  task,
  segment,
  edit,
  correct,
  logTime,
  start,
  stop,
  busy,
  schedule,
  report,
  close,
  clearSegment,
  editProject,
}: {
  snapshot: Snapshot;
  now: number;
  overdue?: string;
  task: Task | null;
  segment: Segment | null;
  edit: (task: Task) => void;
  correct: (segment: Segment) => void;
  logTime: (task: Task) => void;
  start: (task: Task) => void;
  stop: () => void;
  busy: boolean;
  schedule: (task: Task) => void;
  report: () => void;
  close: () => void;
  clearSegment: () => void;
  editProject: (project: Project) => void;
}) {
  const { state } = snapshot;
  const timezone = state.meta.calendar.timezone;
  const dismiss = (
    <button
      className="icon-button"
      aria-label="Close inspector"
      title="Close inspector"
      onClick={close}
    >
      <X size={15} />
    </button>
  );
  if (segment) {
    const display = timerDisplay(segment, snapshot);
    const incident = state.interruptions.find(
      (i) => i.id === segment.interruption_id,
    );
    return (
      <aside className="task-inspector" aria-label="Activity inspector">
        <div className="inspector-heading">
          <span>Recorded activity</span>
          <div className="actions">
            <button className="text-button" onClick={clearSegment}>
              Task details
            </button>
            {dismiss}
          </div>
        </div>
        <div className="inspector-scroll">
          <h2>{segment.activity.title}</h2>
          <p className="hint">
            {segment.activity.category} · {segment.status}
          </p>
          <dl className="properties">
            <div>
              <dt>Started</dt>
              <dd>{dateTime(segment.start, segment.timezone, true)}</dd>
            </div>
            <div>
              <dt>{display.gap ? "Confirmed through" : "Ended"}</dt>
              <dd>
                {segment.end
                  ? dateTime(segment.end, segment.timezone, true)
                  : display.gap
                    ? `${dateTime(display.end, segment.timezone, true)} · ${display.label}`
                    : display.running
                      ? "Running"
                      : display.label}
              </dd>
            </div>
            <div>
              <dt>Recorded zone</dt>
              <dd>{segment.timezone}</dd>
            </div>
            <div>
              <dt>Source</dt>
              <dd>{segment.source}</dd>
            </div>
          </dl>
          {incident && (
            <section className="inspector-section">
              <h3>Interruption context</h3>
              <p>{incident.reason}</p>
              <dl className="properties">
                <div>
                  <dt>Initial estimate</dt>
                  <dd>{duration(incident.estimated_seconds)}</dd>
                </div>
                <div>
                  <dt>Displaced task</dt>
                  <dd>
                    {state.tasks.find(
                      (t) => t.id === incident.displaced_task_id,
                    )?.title ?? "General activity"}
                  </dd>
                </div>
              </dl>
            </section>
          )}
          {segment.activity.notes && (
            <section className="inspector-section">
              <h3>Private notes</h3>
              <p>{segment.activity.notes}</p>
            </section>
          )}
          {segment.end !== null && (
            <button className="button" onClick={() => correct(segment)}>
              Correct record
            </button>
          )}
        </div>
        <button className="button inspector-report" onClick={report}>
          <FileText size={14} />
          Daily report
        </button>
      </aside>
    );
  }
  if (!task)
    return (
      <aside className="task-inspector" aria-label="Task inspector">
        <div className="inspector-heading">Task details {dismiss}</div>
        <p className="hint inspector-empty">Select a task</p>
      </aside>
    );
  const forecast = snapshot.forecast.forecasts.find(
    (f) => f.task_id === task.id,
  );
  const project = state.projects.find((p) => p.id === task.project_id);
  const automatic = autoStartDisplay(task, snapshot);
  const display = trackingTask(snapshot, task)
    ? timerDisplay(snapshot.active!, snapshot, Math.max(snapshot.now, now))
    : null;
  const impacts = state.impacts
    .filter((i) => i.task_id === task.id)
    .slice(-8)
    .reverse();
  return (
    <aside className="task-inspector" aria-label="Task inspector">
      <div className="inspector-heading">
        <span>Task details</span>
        <div className="actions">
          <button
            className="icon-button"
            aria-label={`Edit ${task.title}`}
            title="Edit task"
            onClick={() => edit(task)}
          >
            <MoreHorizontal size={16} />
          </button>
          {dismiss}
        </div>{" "}
      </div>
      <div className="inspector-scroll">
        <h2>{task.title}</h2>
        <p className="hint">
          {project?.name}
          {task.external && (
            <> · Zoho {task.external.key ?? task.external.task_id}</>
          )}
        </p>
        <div className="inspector-task-actions">
          {task.status !== "done" && task.status !== "blocked" && (
            <button
              className="button"
              disabled={busy || state.meta.recovery_required}
              onClick={() => schedule(task)}
            >
              <CalendarPlus size={13} />
              Schedule task
            </button>
          )}
          <button className="button" onClick={() => edit(task)}>
            Edit task
          </button>
          <button
            className="button"
            disabled={busy}
            onClick={() => logTime(task)}
          >
            Log time
          </button>
          {task.status !== "done" && (
            <TaskTimerButton
              snapshot={snapshot}
              task={task}
              start={start}
              stop={stop}
              busy={busy}
            />
          )}
        </div>
        {task.description && (
          <p className="inspector-description">{task.description}</p>
        )}
        <SavedTaskImages key={task.id} task={task} />
        <section className="inspector-task-time" aria-label="Task time spent">
          <span className="hint">Time spent</span>
          <TaskTimeReadout snapshot={snapshot} task={task} now={now} />
        </section>
        <dl className="properties">
          <div>
            <dt>Status</dt>
            <dd>
              {task.status === "done"
                ? "Completed"
                : snapshot.active?.activity.task_id === task.id
                  ? "In progress"
                  : task.status === "blocked"
                    ? "Blocked"
                    : task.status === "in_progress"
                      ? "In progress"
                      : "Open"}
            </dd>
          </div>
          <div>
            <dt>Timer</dt>
            <dd
              className={
                display?.gap || display?.cutoffReached
                  ? "warning-text"
                  : display
                    ? "tracking-status"
                    : ""
              }
            >
              {display
                ? display.gap || display.cutoffReached
                  ? display.label
                  : "Running"
                : state.meta.paused_task_ids.includes(task.id)
                  ? "Paused"
                  : "Not running"}
            </dd>
          </div>
          <div>
            <dt>Auto-start</dt>
            <dd className={automatic.warning ? "warning-text" : ""}>
              {automatic.label}
            </dd>
          </div>
          <div>
            <dt>Remaining</dt>
            <dd>
              {duration(forecast?.remaining_seconds ?? task.estimate_seconds)}
            </dd>
          </div>
          <div>
            <dt>Agreed due</dt>
            <dd>{dateTime(task.deadline, timezone)}</dd>
          </div>
          {overdue && (
            <div>
              <dt>Overdue by</dt>
              <dd className="warning-text">{overdue}</dd>
            </div>
          )}
          <div>
            <dt>Scheduled start</dt>
            <dd>
              {scheduledStart(snapshot, task) === null
                ? "Not scheduled"
                : dateTime(scheduledStart(snapshot, task), timezone)}
            </dd>
          </div>
          <div>
            <dt>Planned finish</dt>
            <dd>{dateTime(plannedFinish(task, snapshot), timezone)}</dd>
          </div>
          <div>
            <dt>Timer stops</dt>
            <dd>
              {task.timer_mode === "manual" ||
              (snapshot.active?.activity.task_id === task.id &&
                snapshot.active.activity.manual_stop)
                ? "Manual stop"
                : timerLimit(task, snapshot) == null
                  ? "Schedule task"
                  : dateTime(timerLimit(task, snapshot), timezone)}
            </dd>
          </div>
          <div>
            <dt>Forecast finish</dt>
            <dd>
              {forecast?.finish
                ? dateTime(forecast.finish, timezone)
                : task.status === "done"
                  ? "Completed"
                  : "Needs review"}
            </dd>
          </div>
        </dl>
        {forecast?.remaining_seconds === 0 && task.status !== "done" && (
          <p className="warning-text">
            Estimate used. Complete or re-estimate this task.
          </p>
        )}
        {automatic.detail && (
          <p className="warning-text auto-start-explanation">
            {automatic.detail}
          </p>
        )}
        <details className="inspector-section">
          <summary>Details</summary>
          <dl className="properties">
            <div>
              <dt>Priority</dt>
              <dd className="capitalize">{task.priority}</dd>
            </div>
            <div>
              <dt>Task type</dt>
              <dd>
                {task.timer_mode === "planned"
                  ? "Auto-stop at planned finish"
                  : task.timer_mode === "deadline"
                    ? "Auto-stop at deadline"
                    : "Standard"}
              </dd>
            </div>
            <div>
              <dt>Original estimate</dt>
              <dd>{duration(task.original_seconds)}</dd>
            </div>
            <div>
              <dt>Original due</dt>
              <dd>{dateTime(task.original_deadline, timezone)}</dd>
            </div>
            {task.external?.due_date && (
              <div>
                <dt>Zoho due</dt>
                <dd>{task.external.due_date}</dd>
              </div>
            )}
            <div>
              <dt>Working shift</dt>
              <dd>{forecast ? signed(forecast.shift_seconds) : "—"}</dd>
            </div>
            {forecast?.low_finish !== null &&
              forecast?.low_finish !== undefined && (
                <div>
                  <dt>Low scenario</dt>
                  <dd>{dateTime(forecast.low_finish, timezone)}</dd>
                </div>
              )}
            {forecast?.high_finish !== null &&
              forecast?.high_finish !== undefined && (
                <div>
                  <dt>High scenario</dt>
                  <dd>{dateTime(forecast.high_finish, timezone)}</dd>
                </div>
              )}
          </dl>
          {project && (
            <section className="project-hours-details">
              <h3>Working hours</h3>
              <p className="hint">{projectHours(project, snapshot)}</p>
              <button
                className="button"
                disabled={busy || state.meta.recovery_required}
                onClick={() => editProject(project)}
              >
                Edit project hours
              </button>
            </section>
          )}
        </details>
        <details className="inspector-section">
          <summary>Why it moved</summary>
          {impacts.length ? (
            <ol className="impact-history">
              {impacts.map((i) => (
                <li key={i.id}>
                  <time>{clock(i.at, timezone)}</time>
                  <div>
                    <strong>{i.reason}</strong>
                    <small>
                      {signed(i.work_seconds)} working ·{" "}
                      {signed(i.wall_seconds)} elapsed
                    </small>
                    <small>
                      {dateTime(i.before, timezone, true)} →{" "}
                      {dateTime(i.after, timezone, true)}
                    </small>
                  </div>
                </li>
              ))}
            </ol>
          ) : (
            <p className="hint">No recorded forecast changes for this task.</p>
          )}
        </details>
      </div>
      <button className="button inspector-report" onClick={report}>
        <FileText size={14} />
        Daily report
      </button>
    </aside>
  );
}

export function TaskTable({
  snapshot,
  now,
  tasks,
  selected,
  select,
  edit,
  start,
  stop,
  busy,
  create,
}: {
  snapshot: Snapshot;
  now: number;
  tasks: Task[];
  selected: string | null;
  select: (task: Task) => void;
  edit: (task: Task) => void;
  start: (task: Task) => void;
  stop: () => void;
  busy: boolean;
  create: () => void;
}) {
  const [limit, setLimit] = useState(100);
  return (
    <section className="task-table-panel" aria-label="Task list">
      {tasks.length ? (
        <table className="data-table task-table">
          <thead>
            <tr>
              <th>Task</th>
              <th>Project</th>
              <th>Time spent</th>
              <th>Remaining</th>
              <th>Scheduled start</th>
              <th>Forecast finish</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {tasks.slice(0, limit).map((t) => {
              const f = snapshot.forecast.forecasts.find(
                (f) => f.task_id === t.id,
              );
              return (
                <tr
                  key={t.id}
                  className={selected === t.id ? "selected" : ""}
                  data-task-id={t.id}
                >
                  <td>
                    <button
                      className="task-row-title"
                      title={t.title}
                      aria-pressed={selected === t.id}
                      onClick={() => select(t)}
                    >
                      {t.status === "done" ? (
                        <Check size={14} />
                      ) : trackingTask(snapshot, t) ? (
                        snapshot.state.meta.recovery_required ? (
                          <PauseCircle size={14} className="warning-text" />
                        ) : (
                          <CircleDot size={14} className="tracking-status" />
                        )
                      ) : (
                        <Circle size={14} />
                      )}
                      <span>{t.title}</span>
                      {trackingTask(snapshot, t) && (
                        <small className="task-running-label">
                          {snapshot.state.meta.recovery_required
                            ? timerDisplay(snapshot.active!, snapshot).label
                            : "Running"}
                        </small>
                      )}
                    </button>
                  </td>
                  <td>
                    {
                      snapshot.state.projects.find((p) => p.id === t.project_id)
                        ?.name
                    }
                  </td>
                  <td>
                    <TaskTimeReadout snapshot={snapshot} task={t} now={now} />
                  </td>
                  <td className="mono">
                    {duration(f?.remaining_seconds ?? t.estimate_seconds)}
                  </td>
                  <td className="mono">
                    {scheduledStart(snapshot, t) === null ? (
                      <span className="hint">Not scheduled</span>
                    ) : (
                      dateTime(
                        scheduledStart(snapshot, t),
                        snapshot.state.meta.calendar.timezone,
                      )
                    )}
                  </td>
                  <td className="mono">
                    {f?.finish
                      ? dateTime(
                          f.finish,
                          snapshot.state.meta.calendar.timezone,
                        )
                      : "—"}
                  </td>
                  <td>
                    <div className="actions">
                      <button
                        className="icon-button"
                        aria-label={`Edit ${t.title} in task list`}
                        onClick={() => edit(t)}
                      >
                        <MoreHorizontal size={15} />
                      </button>
                      {t.status !== "done" && (
                        <TaskTimerButton
                          snapshot={snapshot}
                          task={t}
                          start={start}
                          stop={stop}
                          busy={busy}
                          iconOnly
                          labelSuffix=" in task list"
                        />
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      ) : (
        <Empty
          title="No matching tasks"
          text="Create a task or adjust the project and search filters."
          action={
            <button className="button" onClick={create}>
              <Plus size={14} />
              New task
            </button>
          }
        />
      )}
      {tasks.length > limit && (
        <button className="button" onClick={() => setLimit((n) => n + 100)}>
          Show more · {tasks.length - limit} remaining
        </button>
      )}
    </section>
  );
}

export function TimerStrip({
  snapshot,
  now,
  selected,
  start,
  busy,
  capture,
  run,
}: {
  snapshot: Snapshot;
  now: number;
  selected: Task | null;
  start: (task: Task) => void;
  busy: boolean;
  capture: () => void;
  run: (action: Action, expected?: number) => void;
}) {
  const [focus, setFocus] = useState(false);
  const [paused, setPaused] = useState<
    { task: string } | { break: string } | null
  >(null);
  const active = snapshot.active;
  const { meta, tasks, breaks } = snapshot.state;
  const display = active
    ? timerDisplay(active, snapshot, Math.max(snapshot.now, now))
    : null;
  const activeTask = tasks.find((task) => task.id === active?.activity.task_id);
  const activeBreak =
    active?.activity.category === "break"
      ? breaks.find(
          (entry) =>
            active.activity.notes === `Planned break ${entry.id}` &&
            !entry.archived,
        )
      : undefined;
  const pausedTask =
    !active &&
    paused &&
    "task" in paused &&
    meta.paused_task_ids.includes(paused.task)
      ? tasks.find((task) => task.id === paused.task)
      : undefined;
  const pausedBreak =
    !active &&
    paused &&
    "break" in paused &&
    meta.paused_break_ids.includes(paused.break)
      ? breaks.find((entry) => entry.id === paused.break && !entry.archived)
      : undefined;
  const pausedTitle = pausedTask?.title ?? pausedBreak?.title;
  const clockTask = activeTask ?? pausedTask;
  const total = clockTask ? taskTime(clockTask, snapshot, now) : null;
  const daily =
    pausedTask ||
    (total?.display &&
      active?.activity.category === "focus" &&
      !active.interruption_id)
      ? total
      : null;
  const elapsed =
    daily?.todayMillis ??
    Math.max(0, (display?.end ?? now) - (active?.start ?? now));
  const disabled = busy || meta.recovery_required;
  const canPause =
    active &&
    (activeBreak ||
      (activeTask &&
        active.activity.category === "focus" &&
        !active.interruption_id));
  const endLabel = !active
    ? ""
    : display && !display.running
      ? display.label
      : active.activity.manual_stop
        ? "Manual stop"
        : display?.cutoff == null
          ? `Started ${clock(active.start, meta.calendar.timezone)}`
          : `Stops ${clock(display.cutoff, meta.calendar.timezone)}`;
  useEffect(() => {
    if (active) setPaused(null);
    else if (!pausedTitle) setFocus(false);
  }, [active?.id, pausedTitle]);
  const controls = (
    <>
      {active && meta.resume_stack.length > 0 && (
        <button
          className="button"
          disabled={disabled}
          title="Resume previous"
          aria-label="Resume previous"
          onClick={() => run({ kind: "finish", resume: true, recovery: false })}
        >
          <Play size={13} />
          <span>Resume previous</span>
        </button>
      )}
      {active?.interruption_id && active.activity.category !== "recovery" && (
        <button
          className="button"
          disabled={disabled}
          title="Record recovery"
          aria-label="Record recovery"
          onClick={() => run({ kind: "finish", resume: false, recovery: true })}
        >
          <RotateCcw size={13} />
          <span>Record recovery</span>
        </button>
      )}
      {!active && !pausedTitle && selected && selected.status !== "done" && (
        <TaskTimerButton
          snapshot={snapshot}
          task={selected}
          start={start}
          stop={() => run({ kind: "stop" })}
          busy={busy}
        />
      )}
      <button
        className="button timer-interrupt"
        disabled={disabled}
        title={active ? "Interrupt" : "Capture interruption"}
        aria-label={active ? "Interrupt" : "Capture interruption"}
        onClick={() => {
          setFocus(false);
          capture();
        }}
      >
        <Zap size={13} />
        <span>{active ? "Interrupt" : "Capture interruption"}</span>
      </button>
      {canPause && (
        <button
          className="timer-round"
          title="Pause timer"
          aria-label="Pause timer"
          disabled={disabled || !display?.running}
          onClick={() => {
            if (activeBreak) {
              setPaused({ break: activeBreak.id });
              run({ kind: "pause_break", id: activeBreak.id }, meta.version);
            } else if (activeTask) {
              setPaused({ task: activeTask.id });
              run({ kind: "pause_task", segment_id: active.id }, meta.version);
            }
          }}
        >
          <Pause size={13} fill="currentColor" />
        </button>
      )}
      {pausedTitle && (
        <button
          className="timer-round"
          title="Resume timer"
          aria-label="Resume timer"
          disabled={disabled}
          onClick={() => {
            if (pausedTask) {
              setFocus(false);
              start(pausedTask);
            }
            if (pausedBreak)
              run({ kind: "start_break", id: pausedBreak.id }, meta.version);
          }}
        >
          <Play size={13} fill="currentColor" />
        </button>
      )}
      {active && (
        <button
          className="timer-round timer-stop"
          aria-label="Stop current activity"
          title="Stop current activity"
          disabled={disabled}
          onClick={() => run({ kind: "stop" })}
        >
          <Square size={11} fill="currentColor" />
        </button>
      )}
    </>
  );
  const title = active?.activity.title ?? pausedTitle;
  const clocks = (active || pausedTask) && (
    <div
      className="timer-clocks"
      title={
        daily && active
          ? `Current session ${elapsedTime(daily.sessionMillis)}`
          : undefined
      }
    >
      <div>
        {daily && <small>Today </small>}
        <time className="elapsed mono" aria-label="Elapsed activity time">
          {elapsedTime(elapsed)}
        </time>
      </div>
      {total && total.totalMillis > elapsed && (
        <small>
          <time aria-label="Active task total time">
            {elapsedTime(total.totalMillis)}
          </time>{" "}
          total
        </small>
      )}
    </div>
  );
  return (
    <>
      <section
        className={`timer-strip ${active ? "active-bar" : ""} ${display?.running ? "running" : ""}`}
        aria-label="Activity timer"
      >
        {title ? (
          <button
            className="timer-description"
            aria-label="Open focus view"
            title={`${title} · Open focus view`}
            onClick={() => setFocus(true)}
          >
            <span className="pulse" />
            <strong>{title}</strong>
          </button>
        ) : (
          <span className="timer-description">
            <Circle size={14} />
            Not tracking
          </span>
        )}
        {clocks}
        {title && (
          <small className="timer-end">
            {pausedTitle ? "Paused" : endLabel}
          </small>
        )}
        {controls}
      </section>
      {title && (
        <button
          className="icon-button timer-focus"
          aria-label="Focus mode"
          title="Focus mode"
          onClick={() => setFocus(true)}
        >
          <Maximize size={15} />
        </button>
      )}
      {focus && title && (
        <Dialog title="Focus mode" close={() => setFocus(false)} wide>
          <div className="focus-session">
            <h1>{title}</h1>
            <p>{pausedTitle ? "Paused" : endLabel}</p>
            {clocks}
            <div className="actions">{controls}</div>
          </div>
        </Dialog>
      )}
    </>
  );
}
