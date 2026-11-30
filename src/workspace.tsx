import { plannedFinish, timerLimit } from "./timer-limit";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from "react";
import {
  CalendarDays,
  CalendarPlus,
  Check,
  Circle,
  CircleDot,
  FileText,
  Folder,
  FolderOpen,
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
import { clock, duration, localDate } from "./api";
import { Empty } from "./components";
import { SidebarDisclosure } from "./SidebarDisclosure";
import { TaskMenu } from "./TaskMenu";
import { timerDisplay } from "./timer-display";
import { elapsedTime, taskTime } from "./task-time";
import { ProjectMenu, type ProjectMode } from "./Projects";
import { projectHours } from "./project-hours";
import { autoStartDisplay } from "./auto-start-display";

export const navigation = [
  { name: "Day plan", icon: CalendarDays },
  { name: "Tasks", icon: ListTodo },
  { name: "Reports", icon: FileText },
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
    const intendedDate =
      task.planned_start != null
        ? formatDate.format(task.planned_start)
        : formatDate.format(task.created_at || task.estimate_at);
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
  const label = `${running ? "Stop" : "Start"} ${task.title}${labelSuffix}`;
  const needsSchedule =
    !running &&
    task.timer_mode === "planned" &&
    (timerLimit(task, snapshot) ?? 0) <= Math.max(snapshot.now, Date.now());
  return (
    <button
      className={`${iconOnly ? "icon-button" : "button"} task-timer-action ${running ? "is-running" : ""} ${className}`}
      aria-label={iconOnly ? label : undefined}
      title={
        needsSchedule
          ? "Schedule a future planned finish before starting this task"
          : label
      }
      disabled={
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
      {running ? <Square size={13} /> : <Play size={13} />}
      {!iconOnly && (running ? "Stop task" : "Start task")}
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
            ? "Live"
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
  edit,
  schedule,
  update,
  remove,
}: {
  snapshot: Snapshot;
  now: number;
  task: Task;
  selected: string | null;
  select: (task: Task) => void;
  start: (task: Task) => void;
  stop: () => void;
  busy: boolean;
  edit: (task: Task) => void;
  schedule: (task: Task) => void;
  update: (action: Action) => void;
  remove: (task: Task) => void;
}) {
  const active = snapshot.active;
  const time = taskTime(task, snapshot, now);
  return (
    <div className={`tree-task ${selected === task.id ? "selected" : ""}`}>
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
      <TaskMenu
        task={task}
        busy={busy || snapshot.state.meta.recovery_required}
        edit={() => edit(task)}
        schedule={() => schedule(task)}
        update={update}
        remove={() => remove(task)}
      />
    </div>
  );
}

export const boardTaskDragType = "application/x-open-work-task";

export function DayBoard({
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
}: {
  snapshot: Snapshot;
  tomorrow?: Pick<Snapshot, "view_start" | "view_end">;
  date: string;
  nextDate: string;
  controls: ReactNode;
  create: (date: string) => void;
  select: (task: Task) => void;
  selected?: string;
  start: (task: Task) => void;
  stop: () => void;
  busy: boolean;
}) {
  const { state } = snapshot;
  const timezone = state.meta.calendar.timezone;
  const today = localDate(snapshot.now, timezone);
  const projects = useMemo(
    () =>
      new Map(state.projects.filter((p) => !p.archived).map((p) => [p.id, p])),
    [state.projects],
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
  const dates = [
    { date, range: snapshot },
    { date: nextDate, range: tomorrow },
  ];
  return (
    <section className="day-board" aria-label="Tasks by day">
      {dates.map(({ date: day, range }, i) => {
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
        const planned: { task: Task; first: Block; seconds: number }[] = [];
        const backlog: Task[] = [];
        const completed: Task[] = [];
        for (const task of state.tasks) {
          if (task.deleted_at !== null || !projects.has(task.project_id))
            continue;
          const blocks = blocksByTask.get(task.id) ?? [];
          const within = range
            ? blocks.filter(
                (block) =>
                  block.start < range.view_end && block.end > range.view_start,
              )
            : [];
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
              localDate(task.settled_at, timezone) === day
            )
              completed.push(task);
          } else if (
            !blocks.length &&
            localDate(
              task.planned_start ?? task.created_at ?? task.estimate_at,
              timezone,
            ) === day
          ) {
            backlog.push(task);
          }
        }
        planned.sort(
          (a, b) =>
            Number(trackingTask(snapshot, b.task)) -
              Number(trackingTask(snapshot, a.task)) ||
            Number(a.task.status === "done") -
              Number(b.task.status === "done") ||
            a.first.start - b.first.start ||
            taskOrder(a.task, b.task),
        );
        const workload = planned
          .filter(({ task }) => task.status !== "done")
          .reduce((sum, { seconds }) => sum + seconds, 0);
        function row(task: Task, first?: Block, seconds?: number) {
          const project = projects.get(task.project_id)!;
          const late = forecasts.get(task.id)?.late_seconds ?? 0;
          const running = trackingTask(snapshot, task);
          const done = task.status === "done";
          const canDrag =
            !busy &&
            !state.meta.recovery_required &&
            !running &&
            !done &&
            task.status !== "blocked" &&
            (!first ||
              (!first.pinned &&
                first.start > Math.max(snapshot.now, Date.now())));
          return (
            <div
              key={task.id}
              className={`board-task ${running ? "tracking" : ""} ${done ? "done" : ""}`}
              draggable={canDrag}
              onDragStart={(event) => {
                event.dataTransfer.setData(
                  boardTaskDragType,
                  JSON.stringify({ taskId: task.id, blockId: first?.id }),
                );
                event.dataTransfer.effectAllowed = "move";
              }}
            >
              <button
                className="board-task-summary"
                aria-label={`Open ${task.title} details`}
                aria-pressed={selected === task.id}
                onClick={() => select(task)}
              >
                <strong>{task.title}</strong>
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
                  <time>
                    {duration(
                      seconds ??
                        forecasts.get(task.id)?.remaining_seconds ??
                        task.estimate_seconds,
                    )}
                  </time>
                  {!done && late > 0 && (
                    <span className="warning-text">{duration(late)} late</span>
                  )}
                </small>
              </button>
              {done ? (
                <Check
                  className="board-done"
                  size={14}
                  aria-label="Completed"
                />
              ) : (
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
        return (
          <section className="board-day" aria-label={title} key={day}>
            <header className="board-day-heading">
              <div>
                <h1>{title}</h1>
                <time dateTime={day}>{sidebarDateLabel(day, "")}</time>
              </div>
              {i === 0 && controls}
            </header>
            {workload > 0 && (
              <div className="board-workload">{duration(workload)} planned</div>
            )}
            <div className="board-task-list">
              {planned.map(({ task, first, seconds }) =>
                row(task, first, seconds),
              )}
              {completed.map((task) => row(task))}
            </div>
            <button
              className="text-button board-add"
              aria-label={`Add task for ${title}`}
              onClick={() => create(day)}
            >
              <Plus size={14} /> Add task
            </button>
            {backlog.length > 0 && (
              <section className="board-unscheduled">
                <h2>Unscheduled</h2>
                <div className="board-task-list">
                  {backlog.sort(taskOrder).map((task) => row(task))}
                </div>
              </section>
            )}
          </section>
        );
      })}
    </section>
  );
}

export function Sidebar({
  snapshot,
  now,
  page,
  navigate,
  selected,
  select,
  projectFilter,
  project,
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
  edit,
  schedule,
  update,
  remove,
}: {
  snapshot: Snapshot;
  now: number;
  page: Page;
  navigate: (page: Page) => void;
  selected: string | null;
  select: (task: Task) => void;
  projectFilter: string | null;
  project: (id: string) => void;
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
  edit: (task: Task) => void;
  schedule: (task: Task) => void;
  update: (action: Action) => void;
  remove: (task: Task) => void;
}) {
  const { state } = snapshot;
  const matching = state.tasks
    .filter(
      (t) =>
        (!projectFilter || t.project_id === projectFilter) &&
        t.deleted_at == null &&
        state.projects.some((p) => p.id === t.project_id && !p.archived) &&
        t.title.toLowerCase().includes(filter.toLowerCase()),
    )
    .slice(0, 100);
  const groups = sidebarTaskGroups(snapshot, matching, date);
  const query = filter.trim();
  const projectIds = state.projects.filter((p) => !p.archived).map((p) => p.id);
  const activeTasks = [
    ...groups.scheduled.flatMap((g) => g.tasks),
    ...groups.unscheduled,
  ];
  const unsettledTasks = [
    ...groups.unsettledScheduled,
    ...groups.unsettledUnscheduled,
  ].flatMap((g) => g.tasks);
  const projectKeys = [
    ...projectIds
      .filter((id) => !query || activeTasks.some((t) => t.project_id === id))
      .map((id) => `active.${id}`),
    ...projectIds
      .filter((id) => unsettledTasks.some((t) => t.project_id === id))
      .map((id) => `unsettled.${id}`),
    ...projectIds
      .filter((id) => groups.settled.some((t) => t.project_id === id))
      .map((id) => `settled.${id}`),
  ];
  const [expandedProject, setExpandedProject] = useState<
    string | null | undefined
  >(() => {
    try {
      const saved = localStorage.getItem("open-work.ui.sidebar.open-project");
      const value: unknown = saved === null ? undefined : JSON.parse(saved);
      return value === null || typeof value === "string" ? value : undefined;
    } catch {
      return undefined;
    }
  });
  const [searchProject, setSearchProject] = useState<{
    query: string;
    project: string | null;
  }>({ query: "", project: null });
  const browsingProject =
    expandedProject === undefined ? (projectKeys[0] ?? null) : expandedProject;
  const openProject = query
    ? searchProject.query === query
      ? searchProject.project
      : (projectKeys[0] ?? null)
    : browsingProject;
  useEffect(() => {
    if (expandedProject === undefined) return;
    try {
      localStorage.setItem(
        "open-work.ui.sidebar.open-project",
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
      edit={edit}
      schedule={schedule}
      update={update}
      remove={remove}
    />
  );
  const projectSection = (
    item: Project,
    scheduledGroups: SidebarTaskGroup[],
    unscheduledTasks: Task[],
    scope: "active" | "settled" | "unsettled" = "active",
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
    if ((scope !== "active" || filter.trim()) && count === 0) return null;
    const preference = `${scope}.${item.id}`;
    return (
      <section
        key={item.id}
        className="sidebar-project"
        aria-label={`${scope === "active" ? "" : scope === "settled" ? "Settled " : "Unsettled "}${item.name} project`}
      >
        <SidebarDisclosure
          label={`${item.name} project`}
          preference={preference}
          search={query}
          expanded={openProject === preference}
          onExpandedChange={(expanded) =>
            query
              ? setSearchProject({
                  query,
                  project: expanded ? preference : null,
                })
              : setExpandedProject(expanded ? preference : null)
          }
          className={`project-disclosure ${projectFilter === item.id ? "selected" : ""}`}
          title={
            <>
              {projectFilter === item.id ? (
                <FolderOpen size={14} style={{ color: item.color }} />
              ) : (
                <Folder size={14} style={{ color: item.color }} />
              )}
              <span>{item.name}</span>
              <small>{count}</small>
            </>
          }
          action={
            <span className="project-actions">
              <button
                className="icon-button project-filter-action"
                aria-label={`Show ${item.name} tasks`}
                title={`Show ${item.name} tasks`}
                onClick={() => project(item.id)}
              >
                <ListTodo size={13} />
              </button>
              <ProjectMenu
                project={item}
                busy={busy || state.meta.recovery_required}
                edit={editProject}
              />
            </span>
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
  return (
    <aside className="workspace-sidebar" aria-label="Workspace navigation">
      <nav aria-label="Workspace views">
        {navigation.slice(0, 4).map(({ name, icon: Icon }) => (
          <button
            key={name}
            className={`nav-item ${page === name && !projectFilter ? "selected" : ""}`}
            aria-label={name === "Day plan" ? "Day plan" : undefined}
            aria-current={page === name && !projectFilter ? "page" : undefined}
            onClick={() => navigate(name)}
          >
            <Icon size={16} />
            <span>{name === "Day plan" ? "Today" : name}</span>
            {name === "Tasks" && (
              <small>
                {
                  state.tasks.filter(
                    (t) =>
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
            className="icon-button"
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
            <Folder size={14} />
          </button>
        </div>
      </div>
      <div className="sidebar-search">
        <Search size={13} />
        <input
          aria-label="Find a task"
          placeholder="Find a task…"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
      </div>
      <div className="project-tree">
        {state.projects
          .filter((p) => !p.archived)
          .map((p) => projectSection(p, groups.scheduled, groups.unscheduled))}
        {state.projects.length === 0 && (
          <button className="text-button" onClick={createProject}>
            <Plus size={14} />
            Create a project
          </button>
        )}
        {state.tasks.length > 100 && (
          <p className="hint">Showing up to 100 matches. Refine your search.</p>
        )}
        {state.tasks.length === 0 && (
          <button className="example-button" onClick={demo}>
            Explore an example day
          </button>
        )}
      </div>
      <div className="sidebar-history">
        {(groups.unsettledScheduled.length > 0 ||
          groups.unsettledUnscheduled.length > 0) && (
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
                  <History size={14} />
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
              {state.projects
                .filter((p) => !p.archived)
                .map((p) =>
                  projectSection(
                    p,
                    groups.unsettledScheduled,
                    [],
                    "unsettled",
                    groups.unsettledUnscheduled,
                  ),
                )}
            </SidebarDisclosure>
          </section>
        )}
        {groups.settled.length > 0 && (
          <section className="settled-section" aria-label="Settled tasks">
            <SidebarDisclosure
              label="Settled"
              preference="history.settled"
              defaultOpen={false}
              search={query}
              className="history-disclosure"
              title={
                <>
                  <History size={14} />
                  <span>Settled</span>
                  <small>{groups.settled.length}</small>
                </>
              }
            >
              {state.projects
                .filter((project) => !project.archived)
                .map((project) =>
                  projectSection(
                    project,
                    groups.settledScheduled,
                    groups.settledUnscheduled,
                    "settled",
                  ),
                )}
            </SidebarDisclosure>
          </section>
        )}
      </div>
      <nav className="sidebar-utilities" aria-label="Workspace tools">
        <button
          className={`nav-item ${page === "Integrations" ? "selected" : ""}`}
          onClick={() => navigate("Integrations")}
        >
          <Plug size={16} />
          <span>Integrations</span>
        </button>
        <button
          className={`nav-item ${page === "Settings" ? "selected" : ""}`}
          onClick={() => navigate("Settings")}
        >
          <Settings size={16} />
          <span>Settings</span>
        </button>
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
  snapshot,
  now,
  task,
  segment,
  edit,
  correct,
  start,
  stop,
  busy,
  schedule,
  report,
  clearSegment,
  editProject,
}: {
  snapshot: Snapshot;
  now: number;
  task: Task | null;
  segment: Segment | null;
  edit: (task: Task) => void;
  correct: (segment: Segment) => void;
  start: (task: Task) => void;
  stop: () => void;
  busy: boolean;
  schedule: (task: Task) => void;
  report: () => void;
  clearSegment: () => void;
  editProject: (project: Project) => void;
}) {
  const { state } = snapshot;
  const timezone = state.meta.calendar.timezone;
  if (segment) {
    const display = timerDisplay(segment, snapshot);
    const incident = state.interruptions.find(
      (i) => i.id === segment.interruption_id,
    );
    return (
      <aside className="task-inspector" aria-label="Activity inspector">
        <div className="inspector-heading">
          <span>Recorded activity</span>
          <button className="text-button" onClick={clearSegment}>
            Task details
          </button>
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
        <div className="inspector-heading">Task details</div>
        <Empty
          title="Select a task"
          text="Its estimates, commitments and recorded schedule impact will appear here."
        />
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
        <button
          className="icon-button"
          aria-label={`Edit ${task.title}`}
          title="Edit task"
          onClick={() => edit(task)}
        >
          <MoreHorizontal size={16} />
        </button>
      </div>
      <div className="inspector-scroll">
        <h2>{task.title}</h2>
        <p className="hint">{project?.name}</p>
        <section className="inspector-task-time" aria-label="Task time spent">
          <span className="hint">Time spent</span>
          <TaskTimeReadout snapshot={snapshot} task={task} now={now} />
          <p className="hint">
            All sessions, including the live timer. Breaks, recovery and
            unreviewed gaps are excluded.
          </p>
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
            <dt>Original estimate</dt>
            <dd>{duration(task.original_seconds)}</dd>
          </div>
          <div>
            <dt>Remaining</dt>
            <dd>
              {duration(forecast?.remaining_seconds ?? task.estimate_seconds)}
            </dd>
          </div>
          <div>
            <dt>Original due</dt>
            <dd>{dateTime(task.original_deadline, timezone)}</dd>
          </div>
          <div>
            <dt>Agreed due</dt>
            <dd>{dateTime(task.deadline, timezone)}</dd>
          </div>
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
              {task.timer_mode === "manual"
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
          <div>
            <dt>Working shift</dt>
            <dd>{forecast ? signed(forecast.shift_seconds) : "—"}</dd>
          </div>
          {forecast && forecast.late_seconds > 0 && (
            <div>
              <dt>Beyond deadline</dt>
              <dd className="warning-text">
                {duration(forecast.late_seconds)} elapsed
              </dd>
            </div>
          )}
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
        {forecast?.remaining_seconds === 0 && task.status !== "done" && (
          <p className="warning-text">
            Estimate used. Complete or re-estimate this task.
          </p>
        )}
        <p className="hint schedule-explanation">
          Due is a finish-by deadline. Scheduled start reserves work; forecast
          finish is an estimate.
        </p>
        {automatic.detail && (
          <p className="warning-text auto-start-explanation">
            {automatic.detail}
          </p>
        )}
        {project && (
          <section className="inspector-section">
            <h3>Working hours</h3>
            <p className="hint">
              {projectHours(project, snapshot)}. Work outside these hours moves
              to the next available period.
            </p>
            <button
              className="button"
              disabled={busy || state.meta.recovery_required}
              onClick={() => editProject(project)}
            >
              Edit project hours
            </button>
          </section>
        )}
        {task.timer_mode === "planned" && (
          <p className="hint">
            Auto-stop follows Planned finish. Due by is a separate commitment.
            Hatching shows time left on the timer.
          </p>
        )}
        {task.timer_mode === "deadline" && (
          <p className="hint">
            Auto-stop follows Agreed due. Resizing planned time changes this
            cutoff only when you also revise the deadline.
          </p>
        )}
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
        <section className="inspector-section">
          <h3>Why it moved</h3>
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
          <p className="hint">
            Recent recorded impacts. Original commitments stay separate.
          </p>
        </section>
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
            {tasks.map((t) => {
              const f = snapshot.forecast.forecasts.find(
                (f) => f.task_id === t.id,
              );
              return (
                <tr key={t.id} className={selected === t.id ? "selected" : ""}>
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
    </section>
  );
}

export function TimerStrip({
  snapshot,
  now,
  selected,
  start,
  capture,
  run,
}: {
  snapshot: Snapshot;
  now: number;
  selected: Task | null;
  start: (task: Task) => void;
  capture: () => void;
  run: (action: Action) => void;
}) {
  const active = snapshot.active;
  const display = active
    ? timerDisplay(active, snapshot, Math.max(snapshot.now, now))
    : null;
  const cutoff = display?.cutoff ?? null;
  const activeTask = snapshot.state.tasks.find(
    (task) => task.id === active?.activity.task_id,
  );
  const total = activeTask ? taskTime(activeTask, snapshot, now) : null;
  const seconds = Math.floor(
    Math.max(0, ((display?.end ?? now) - (active?.start ?? now)) / 1000),
  );
  const timer = `${Math.floor(seconds / 3600) > 0 ? `${Math.floor(seconds / 3600)}:` : ""}${String(Math.floor(seconds / 60) % 60).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
  return (
    <section
      className={`timer-strip ${active ? "active-bar" : ""}`}
      aria-label="Activity timer"
    >
      {display?.gap ? (
        <PauseCircle size={17} className="warning-text" />
      ) : active ? (
        <CircleDot
          size={17}
          className={
            snapshot.state.meta.recovery_required
              ? "warning-text"
              : "tracking-icon"
          }
        />
      ) : (
        <Circle size={17} />
      )}
      <div className="timer-description">
        <strong>{active?.activity.title ?? "Not tracking"}</strong>
        <small>
          {display && !display.running
            ? display?.label
            : active
              ? `${active.activity.category} · started ${clock(active.start, snapshot.state.meta.calendar.timezone)}${cutoff !== null ? ` · auto-stops ${clock(cutoff, snapshot.state.meta.calendar.timezone)}` : ""}`
              : "Select a task or capture an interruption"}
        </small>
      </div>
      {active ? (
        <>
          <div className="timer-clocks">
            <span>
              <small>Session</small>
              <time className="elapsed mono" aria-label="Elapsed activity time">
                {timer}
              </time>
            </span>
            {total && (
              <span>
                <small>Task total</small>
                <time className="mono" aria-label="Active task total time">
                  {elapsedTime(total.totalMillis)}
                </time>
              </span>
            )}
          </div>
          {snapshot.state.meta.resume_stack.length > 0 && (
            <button
              className="button"
              disabled={snapshot.state.meta.recovery_required}
              onClick={() =>
                run({ kind: "finish", resume: true, recovery: false })
              }
            >
              <Play size={13} />
              Resume previous
            </button>
          )}
          {active.interruption_id &&
            active.activity.category !== "recovery" && (
              <button
                className="button"
                disabled={snapshot.state.meta.recovery_required}
                onClick={() =>
                  run({ kind: "finish", resume: false, recovery: true })
                }
              >
                <RotateCcw size={13} />
                Record recovery
              </button>
            )}
          <button
            className="button"
            disabled={snapshot.state.meta.recovery_required}
            onClick={capture}
          >
            <Zap size={13} />
            Interrupt
          </button>
          <button
            className="icon-button"
            aria-label="Stop current activity"
            disabled={snapshot.state.meta.recovery_required}
            onClick={() => run({ kind: "stop" })}
          >
            <Square size={16} />
          </button>
        </>
      ) : (
        <>
          {selected && selected.status !== "done" && (
            <button
              className="button"
              aria-label="Start selected task"
              onClick={() => start(selected)}
            >
              <Play size={13} />
              Start task
            </button>
          )}
          <button className="button" onClick={capture}>
            <Plus size={13} />
            Capture interruption
          </button>
        </>
      )}
    </section>
  );
}
