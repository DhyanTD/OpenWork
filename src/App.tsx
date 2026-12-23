import { timerLimit } from "./timer-limit";
import { needsManualResume, overdueTasks, taskStartAction } from "./task-time";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from "react";
import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  CalendarCheck2,
  TriangleAlert,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Coffee,
  Folder,
  LocateFixed,
  PanelsTopLeft,
  X,
} from "lucide-react";
import type {
  Action,
  CalendarEvent,
  ExternalTask,
  ProfileList,
  Preview,
  Segment,
  Snapshot,
  Task,
  TaskImage,
  Project,
} from "./contracts";
import {
  call,
  clock,
  localDate,
  mutate,
  duration,
  loadProfiles,
  profilePreference,
} from "./api";
import { ProfileDialog } from "./Profiles";
import { timerDisplay } from "./timer-display";
import {
  EventForm,
  InterruptForm,
  ManualForm,
  SettingsPanel,
  TaskForm,
  Welcome,
  DeleteTaskDialog,
  Dialog,
  Form,
} from "./components";
import { BreakEditor, breakPresets } from "./Breaks";
import { ProjectForm, ProjectManager, type ProjectMode } from "./Projects";
import {
  ActionMenu,
  CloseActivityDialog,
  CommandPalette,
  WindowChrome,
  type Command,
} from "./desktop";
import Timeline, { ScheduleReview, ScheduleTaskForm } from "./Timeline";
import { remainingWork, useRemainingWork } from "./RemainingWork";
import type { CorrectTime } from "./ActualBlock";
import type { TimeRange } from "./timeline-gestures";
import { ActivityPage, IntegrationsPage, ReportsPage } from "./pages";
import { TaskMenu, type TaskMenuAnchor } from "./TaskMenu";
import { useZohoAccount } from "./DirectZoho";
import { PublishZohoTask } from "./PublishZohoTask";
import type { ZohoSyncError } from "./useZohoPublication";
import { ZohoTimeReview, ZohoWorkspace } from "./ZohoWorkspace";
import {
  DayBoard,
  type BoardDestination,
  PaneDivider,
  Sidebar,
  TaskInspector,
  TaskTable,
  TimerStrip,
  type Page,
} from "./workspace";

type Modal =
  | {
      kind: "task";
      task?: Task;
      date?: string;
      imported?: { title: string; external: ExternalTask };
    }
  | { kind: "delete-task"; task: Task }
  | { kind: "zoho-task"; taskId: string; syncError?: ZohoSyncError }
  | { kind: "zoho-time"; taskId: string }
  | { kind: "zoho-workspace" }
  | { kind: "project"; project?: Project; mode?: ProjectMode }
  | { kind: "projects" }
  | { kind: "profiles" }
  | { kind: "interrupt" }
  | {
      kind: "manual";
      task?: Task;
      segment?: Segment;
      proposed?: TimeRange;
      expected?: number;
    }
  | { kind: "welcome" }
  | { kind: "break"; preset: string }
  | { kind: "event"; event?: CalendarEvent }
  | { kind: "schedule"; task: Task; date?: string }
  | {
      kind: "move-day";
      task: Task;
      sourceDay?: string;
      destinationDay?: string;
    }
  | { kind: "resume-manually"; task: Task };
function addDays(date: string, days: number): string {
  const day = new Date(`${date}T12:00:00Z`);
  day.setUTCDate(day.getUTCDate() + days);
  return day.toISOString().slice(0, 10);
}
function usePreference<T extends string | number | boolean>(
  key: string,
  fallback: T,
) {
  const storageKey =
    key === "selected-task" ? profilePreference(key) : `open-work.ui.${key}`;
  const [value, set] = useState<T>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) ?? "null") as T;
      return typeof saved === typeof fallback &&
        (typeof saved !== "number" || Number.isFinite(saved))
        ? saved
        : fallback;
    } catch {
      return fallback;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(value));
    } catch {
      /* The workspace remains usable when preference storage is unavailable. */
    }
  }, [storageKey, value]);
  return [value, set] as const;
}

function useMedia(query: string) {
  const [matches, setMatches] = useState(
    () => window.matchMedia(query).matches,
  );
  useEffect(() => {
    const media = window.matchMedia(query);
    const update = () => setMatches(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, [query]);
  return matches;
}

function RecoveryBanner({ children }: { children: ReactNode }) {
  const banner = useRef<HTMLDivElement>(null);
  const [highlighted, setHighlighted] = useState(true);
  useEffect(() => {
    let timeout: number;
    function highlight(event?: Event) {
      if (
        event?.target instanceof Node &&
        banner.current?.contains(event.target)
      )
        return;
      setHighlighted(true);
      window.clearTimeout(timeout);
      timeout = window.setTimeout(() => setHighlighted(false), 1100);
    }
    function onKey(event: KeyboardEvent) {
      if (!event.repeat && (event.key === "Enter" || event.key === " "))
        highlight(event);
    }
    highlight();
    // Disabled controls can receive a pointer press without firing a click.
    document.addEventListener("pointerdown", highlight, true);
    document.addEventListener("keydown", onKey, true);
    return () => {
      window.clearTimeout(timeout);
      document.removeEventListener("pointerdown", highlight, true);
      document.removeEventListener("keydown", onKey, true);
    };
  }, []);
  return (
    <div
      ref={banner}
      className="recovery-banner"
      data-highlighted={highlighted}
      role="alert"
    >
      {children}
    </div>
  );
}

export default function App() {
  const profiles = useQuery({
    queryKey: ["profiles"],
    queryFn: loadProfiles,
    staleTime: Infinity,
  });
  if (profiles.data) return <WorkspaceApp profiles={profiles.data} />;
  return (
    <div className="boot">
      <PanelsTopLeft size={24} />
      <h1>
        {profiles.error ? "Could not open profiles" : "Opening Open Work…"}
      </h1>
      {profiles.error && (
        <>
          <p>{profiles.error.message}</p>
          <button className="button" onClick={() => void profiles.refetch()}>
            Try again
          </button>
        </>
      )}
    </div>
  );
}

function WorkspaceApp({ profiles }: { profiles: ProfileList }) {
  const profile = profiles.items.find(
    (item) => item.id === profiles.active_id,
  )!;
  const client = useQueryClient();
  const [page, setPage] = useState<Page>("Day plan");
  const [date, setDate] = useState(localDate());
  const [view, setView] = useState<"day" | "week">("day");
  const [focusNow, setFocusNow] = useState(0);
  const previousToday = useRef<string | null>(null);
  const [modal, setModal] = useState<Modal | null>(null);
  const [taskMenu, setTaskMenu] = useState<TaskMenuAnchor | null>(null);
  const zohoAccount = useZohoAccount().data;
  const dismissTaskMenu = useCallback(() => setTaskMenu(null), []);
  const [proposal, setProposal] = useState<Preview | null>(null);
  const [proposalDate, setProposalDate] = useState<string | null>(null);
  const propose = useCallback(
    (preview: Preview, revealDate: string | null = null) => {
      setProposal(preview);
      setProposalDate(revealDate);
    },
    [],
  );
  const [toast, setToast] = useState("");
  const [now, setNow] = useState(Date.now());
  const [filter, setFilter] = useState("");
  const [projectFilterId, setProjectFilterId] = useState<string | null>(null);
  const [selectedId, setSelectedId] = usePreference<string>(
    "selected-task",
    "",
  );
  const [selectedSegment, setSelectedSegment] = useState<Segment | null>(null);
  const [sidebarVisible, setSidebarVisible] = usePreference<boolean>(
    "sidebar-open",
    true,
  );
  const narrow = useMedia("(max-width: 990px)");
  const systemDark = useMedia("(prefers-color-scheme: dark)");
  const [drawer, setDrawer] = useState(false);
  const [mobileTimeline, setMobileTimeline] = useState(false);
  const sidebarOpen = narrow ? drawer : sidebarVisible;
  const setSidebarOpen = narrow ? setDrawer : setSidebarVisible;
  const toggleSidebar = () => setSidebarOpen((open) => !open);
  useEffect(() => setDrawer(false), [narrow, page, modal]);
  const [windowWidth, setWindowWidth] = useState(window.innerWidth);
  useEffect(() => {
    const resized = () => setWindowWidth(window.innerWidth);
    window.addEventListener("resize", resized);
    return () => window.removeEventListener("resize", resized);
  }, []);
  const [inspectorOpen, setInspectorOpen] = usePreference<boolean>(
    "details-open",
    false,
  );
  const [sidebarWidth, setSidebarWidth] = usePreference<number>(
    "sidebar-width",
    0,
  );
  const defaultWidth =
    windowWidth <= 1230
      ? 201
      : Math.round(Math.min(288, Math.max(218, windowWidth * 0.165)));
  // Keep all three columns visible at desktop widths without losing the saved width.
  const sidebarLimit = Math.max(201, Math.min(300, windowWidth - 780));
  const sidebarSize =
    sidebarWidth > 176 ? Math.min(sidebarLimit, sidebarWidth) : defaultWidth;
  const [inspectorWidth, setInspectorWidth] = usePreference<number>(
    "inspector-width",
    276,
  );
  useEffect(() => setSelectedSegment(null), [date]);
  const [pending, setPending] = useState(0);
  const [commandsOpen, setCommandsOpen] = useState(false);
  const [closeRequested, setCloseRequested] = useState(false);
  const [appearance, setAppearance] = usePreference<string>(
    "appearance",
    "system",
  );
  useEffect(() => {
    document.documentElement.dataset.appearance = ["light", "dark"].includes(
      appearance,
    )
      ? appearance
      : "system";
  }, [appearance]);
  const current = useRef<Snapshot | null>(null);
  const createTaskOn = useCallback((targetDate: string) => {
    const state = current.current?.state;
    if (!state) return;
    setModal(
      state.projects.some((project) => !project.archived)
        ? { kind: "task", date: targetDate }
        : { kind: "project" },
    );
  }, []);
  const createTask = useCallback(
    () => createTaskOn(date),
    [createTaskOn, date],
  );
  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if (
        event.key === "Escape" &&
        drawer &&
        !document.querySelector("dialog[open]")
      ) {
        setDrawer(false);
        return;
      }
      if (
        event.key === "Escape" &&
        !event.defaultPrevented &&
        inspectorOpen &&
        !document.querySelector("dialog[open]")
      ) {
        setInspectorOpen(false);
        return;
      }
      if ((!event.ctrlKey && !event.metaKey) || event.altKey || event.repeat)
        return;
      const key = event.key.toLowerCase();
      const dialogOpen = !!document.querySelector("dialog[open]");
      if (key === "n" && !event.shiftKey) {
        event.preventDefault();
        if (
          !modal &&
          !proposal &&
          !closeRequested &&
          (!dialogOpen || commandsOpen)
        ) {
          setCommandsOpen(false);
          createTask();
        }
        return;
      }
      if (dialogOpen && !commandsOpen) return;
      if (key === "k" && !event.shiftKey) {
        event.preventDefault();
        setCommandsOpen((open) => !open);
      }
      if (
        key === "i" &&
        event.shiftKey &&
        !current.current?.state.meta.recovery_required
      ) {
        event.preventDefault();
        setCommandsOpen(false);
        setModal({ kind: "interrupt" });
      }
      if (key === "b") {
        event.preventDefault();
        if (event.shiftKey) setInspectorOpen((open) => !open);
        else setSidebarOpen((open) => !open);
      }
    }
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, [
    closeRequested,
    drawer,
    commandsOpen,
    createTask,
    inspectorOpen,
    modal,
    proposal,
    setSidebarOpen,
    setInspectorOpen,
  ]);
  const closing = useRef(false);
  const welcomed = useRef(false);
  const workspace = useQuery({
    queryKey: ["workspace", date],
    queryFn: async () => {
      const reply = await call({ kind: "snapshot", date });
      if (!reply.snapshot) throw new Error("No workspace response");
      return reply.snapshot;
    },
  });
  const snapshot = workspace.data;
  const nextDate = addDays(date, 1);
  const tomorrow = useQuery({
    queryKey: ["workspace", nextDate],
    enabled: page === "Day plan" && view === "day" && !!snapshot,
    queryFn: async () => {
      const reply = await call({ kind: "snapshot", date: nextDate });
      if (!reply.snapshot) throw new Error("No workspace response");
      return reply.snapshot;
    },
    select: ({ view_start, view_end }) => ({ view_start, view_end }),
  });
  useEffect(() => {
    if (!snapshot) return;
    const today = localDate(now, snapshot.state.meta.calendar.timezone);
    if (
      previousToday.current === null ||
      (previousToday.current !== today && date === previousToday.current)
    )
      setDate(today);
    else if (previousToday.current !== today)
      // Refresh today's task clocks even when a different date stays selected.
      void client.invalidateQueries({ queryKey: ["workspace"] });
    previousToday.current = today;
  }, [now, date, snapshot, client]);
  if (snapshot) current.current = snapshot;
  const refresh = useCallback(() => {
    void client.invalidateQueries({ queryKey: ["workspace"] });
  }, [client]);
  const notify = useCallback((message: string) => setToast(message), []);
  const act = useCallback(
    async (action: Action, expected?: number, images?: TaskImage[]) => {
      const latest = current.current;
      if (!latest) throw new Error("Workspace is still loading");
      setPending((n) => n + 1);
      try {
        const reply = await mutate(action, latest, expected, images);
        if (
          action.kind === "correct_segment" ||
          action.kind === "trim_task_time"
        )
          setSelectedSegment(null);
        if (action.kind === "trim_task_time")
          setToast("Recorded time corrected");
        if (action.kind === "undo_task_move") setToast("Move undone");
        if (reply.snapshot) {
          const today = localDate(
            reply.snapshot.now,
            reply.snapshot.state.meta.calendar.timezone,
          );
          current.current = date === today ? reply.snapshot : current.current;
          client.setQueryData(["workspace", today], reply.snapshot);
          await client.invalidateQueries({
            queryKey: ["workspace"],
            predicate: (query) => query.queryKey[1] !== today,
          });
        } else await client.invalidateQueries({ queryKey: ["workspace"] });
        if (reply.created_task_id)
          return reply.snapshot?.state.tasks.find(
            ({ id }) => id === reply.created_task_id,
          );
      } catch (error) {
        refresh();
        throw error;
      } finally {
        setPending((n) => n - 1);
      }
    },
    [client, date, refresh],
  );
  const run = (action: Action, expected?: number) => {
    void act(action, expected).catch((e: Error) => notify(e.message));
  };
  useEffect(() => {
    const task = snapshot?.state.tasks.find(
      (t) => t.id === snapshot.active?.activity.task_id,
    );
    if (!snapshot || snapshot.state.meta.recovery_required) return;
    const boundaries = snapshot.state.tasks.flatMap((t) =>
      t.auto_start_at != null &&
      (t.auto_start_at > snapshot.now || !snapshot.active)
        ? [t.auto_start_at]
        : [],
    );
    const cutoff = task && snapshot ? timerLimit(task, snapshot) : null;
    if (cutoff != null) boundaries.push(cutoff);
    if (!boundaries.length) return;
    // Wake the view at its boundary; the Rust worker remains authoritative.
    const wake = setTimeout(
      () => {
        void call({ kind: "heartbeat" })
          .then(refresh)
          .catch((error: Error) => notify(error.message));
      },
      Math.min(
        2_147_483_647,
        Math.max(0, Math.min(...boundaries) - Date.now()),
      ),
    );
    return () => clearTimeout(wake);
  }, [snapshot, refresh, notify]);
  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 1000);
    const heartbeat = setInterval(() => {
      void call({ kind: "heartbeat" })
        .then(refresh)
        .catch((e: Error) => notify(e.message));
    }, 15000);
    return () => {
      clearInterval(tick);
      clearInterval(heartbeat);
    };
  }, [notify, refresh]);
  useEffect(() => {
    if (
      snapshot &&
      !snapshot.state.meta.calendar.accepted &&
      !welcomed.current
    ) {
      setModal({ kind: "welcome" });
      welcomed.current = true;
    }
  }, [snapshot]);
  useEffect(() => {
    if (!isTauri()) return;
    const quick = listen("quick-interrupt", () => {
      setCommandsOpen(false);
      setModal({ kind: "interrupt" });
    });
    const close = getCurrentWindow().onCloseRequested((event) => {
      if (closing.current || !current.current?.active) return;
      event.preventDefault();
      setCloseRequested(true);
    });
    const timerChanged = listen("timer-state-changed", refresh);
    const timerError = listen<string>("timer-error", (event) =>
      notify(event.payload),
    );
    return () => {
      void quick.then((unlisten) => unlisten());
      void close.then((unlisten) => unlisten());
      void timerChanged.then((unlisten) => unlisten());
      void timerError.then((unlisten) => unlisten());
    };
  }, [refresh, notify]);
  const replan = useCallback(async () => {
    try {
      const reply = await call({
        kind: "preview",
        anchor: Date.now(),
        blocks:
          current.current?.state.meta.plan.filter(
            (b) => b.pinned || b.manual,
          ) ?? [],
        reason: "Replanned remaining work",
      });
      if (reply.preview) propose(reply.preview);
    } catch (e) {
      notify(e instanceof Error ? e.message : "Could not compute the schedule");
    }
  }, [notify, propose]);
  if (!snapshot)
    return (
      <div className="boot">
        <PanelsTopLeft size={24} />
        <h1>
          {workspace.error
            ? "Could not open your workspace"
            : "Opening Open Work…"}
        </h1>
        <p>{workspace.error?.message ?? "Reading local data."}</p>
        {workspace.error && (
          <button
            className="button"
            onClick={() => {
              void workspace.refetch();
            }}
          >
            Try again
          </button>
        )}
      </div>
    );

  const { state } = snapshot;
  const timezone = state.meta.calendar.timezone;
  const zohoTask =
    modal?.kind === "zoho-task" || modal?.kind === "zoho-time"
      ? state.tasks.find(
          ({ id, deleted_at }) => id === modal.taskId && deleted_at === null,
        )
      : undefined;
  const menuTask =
    taskMenu &&
    state.tasks.find(
      (task) => task.id === taskMenu.taskId && task.deleted_at === null,
    );
  const menuBusy =
    pending > 0 || state.meta.recovery_required || !!modal || !!proposal;
  function openTaskCardMenu(
    event: ReactMouseEvent | ReactKeyboardEvent,
    point?: { left: number; top: number },
  ) {
    if (!(event.target instanceof Element)) return;
    const card = event.target.closest<HTMLElement>("[data-task-id]");
    const taskId = card?.dataset.taskId;
    if (!card || !taskId) return;
    event.preventDefault();
    if (menuBusy) return;
    const source =
      event.target.closest<HTMLElement>(
        "button:not(:disabled), [tabindex='0']",
      ) ??
      card.querySelector<HTMLElement>("button:not(:disabled)") ??
      card;
    const rect = source.getBoundingClientRect();
    setTaskMenu({
      taskId,
      source,
      movedFrom: card.dataset.movedFrom,
      left: point?.left ?? rect.left,
      top: point?.top ?? rect.bottom,
      date: card.closest<HTMLElement>("[data-task-date]")?.dataset.taskDate,
    });
  }
  const projectFilter = state.projects.find(
    (p) => p.id === projectFilterId && (!p.archived || page === "Reports"),
  );
  const search = filter.trim().toLowerCase();
  const searchedTasks = state.tasks.filter(
    (t) =>
      t.deleted_at == null &&
      state.projects.some((p) => p.id === t.project_id && !p.archived) &&
      t.title.toLowerCase().includes(search),
  );
  const matchingTasks = projectFilter
    ? searchedTasks.filter((t) => t.project_id === projectFilter.id)
    : searchedTasks;
  const selected =
    matchingTasks.find((t) => t.id === selectedId) ??
    matchingTasks.find((t) => t.id === snapshot.active?.activity.task_id) ??
    matchingTasks[0] ??
    null;
  const inspectedSegment = selectedSegment
    ? (state.segments.find((s) => s.id === selectedSegment.id) ??
      selectedSegment)
    : null;
  const activeDisplay = snapshot.active
    ? timerDisplay(snapshot.active, snapshot, now)
    : null;
  const workPage = page === "Day plan" || page === "Tasks";
  const showInspector =
    inspectorOpen &&
    (workPage || (page === "Activity" && inspectedSegment !== null));
  const hasSchedule = (task: Task) =>
    task.planned_start !== null ||
    state.meta.plan.some(
      (block) => block.task_id === task.id && block.end > snapshot.now,
    );
  async function moveBoardTask(task: Task, destination: BoardDestination) {
    try {
      if (typeof destination === "string" && !hasSchedule(task)) {
        await act({
          kind: "set_task_later",
          task_id: task.id,
          later: destination === "later",
        });
        return;
      }
      if (
        typeof destination !== "string" &&
        snapshot &&
        remainingWork(task, snapshot) === 0
      ) {
        setModal({ kind: "move-day", task, destinationDay: destination.day });
        return;
      }
      propose(await previewBoardMove(task, destination));
    } catch (error) {
      notify(
        error instanceof Error
          ? error.message
          : "Could not change the schedule.",
      );
    }
  }
  const start = (task: Task, expected?: number) => {
    if (needsManualResume(task, snapshot)) {
      setModal({ kind: "resume-manually", task });
      return;
    }
    run(taskStartAction(task, snapshot), expected);
  };
  const select = (task: Task) => {
    setDrawer(false);
    if (projectFilter && projectFilter.id !== task.project_id)
      setProjectFilterId(task.project_id);
    setSelectedId(task.id);
    setSelectedSegment(null);
    setInspectorOpen(true);
  };
  const inspectSegment = (segment: Segment) => {
    setSelectedSegment(segment);
    setInspectorOpen(true);
  };
  const navigate = (next: Page) => {
    setDrawer(false);
    setPage(next);
    if (projectFilter?.archived) setProjectFilterId(null);
    setSelectedSegment(null);
  };
  const reviewZohoExports = () => {
    setModal(null);
    navigate("Integrations");
  };
  const chooseProject = (id: string | null) => {
    setDrawer(false);
    setProjectFilterId(id);
    if (id && inspectedSegment?.activity.project_id !== id)
      setSelectedSegment(null);
  };
  const projectChip = projectFilter && (
    <button
      className="project-filter-chip"
      aria-label={`Remove ${projectFilter.name} filter`}
      title={`Remove ${projectFilter.name} filter`}
      onClick={() => chooseProject(null)}
    >
      <Folder size={14} style={{ color: projectFilter.color }} />
      <span>{projectFilter.name}</span>
      <X size={14} />
    </button>
  );
  const changedPlan = state.audit
    .filter((a) => ["apply_plan", "apply_timeline"].includes(a.kind))
    .at(-1);
  const overdue = overdueTasks(
    snapshot,
    Math.max(now, snapshot.now),
    projectFilter?.id,
  );
  const commands: Command[] = [
    {
      id: "interrupt",
      title: "Capture interruption",
      detail: "Keep the current task’s place",
      shortcut: "Ctrl Shift I",
      disabled: state.meta.recovery_required,
      run: () => setModal({ kind: "interrupt" }),
    },
    { id: "new-task", title: "New task", shortcut: "Ctrl N", run: createTask },
    {
      id: "schedule-task",
      title: "Schedule selected task",
      detail: "Reserve remaining work from a specific start",
      disabled:
        !selected ||
        selected.status === "done" ||
        selected.status === "blocked" ||
        state.meta.recovery_required,
      run: () => {
        if (selected) setModal({ kind: "schedule", task: selected });
      },
    },
    {
      id: "new-project",
      title: "New project",
      run: () => setModal({ kind: "project" }),
    },
    {
      id: "manual",
      title: "Log past work",
      run: () => setModal({ kind: "manual" }),
    },
    {
      id: "review",
      title: "Review schedule",
      detail: "Preview changes before applying",
      disabled: state.meta.recovery_required,
      run: () => {
        void replan();
      },
    },
    {
      id: "reports",
      title: "Open daily report",
      run: () => navigate("Reports"),
    },
    {
      id: "today",
      title: "Go to today",
      run: () => {
        navigate("Day plan");
        setDate(localDate(now, timezone));
        setFocusNow((value) => value + 1);
      },
    },
    { id: "settings", title: "Open settings", run: () => navigate("Settings") },
    {
      id: "profiles",
      title: "Switch or create a profile",
      detail: profile.name,
      run: () => setModal({ kind: "profiles" }),
    },
    {
      id: "sidebar",
      title: sidebarOpen ? "Hide sidebar" : "Show sidebar",
      shortcut: "Ctrl B",
      run: () => setSidebarOpen((open) => !open),
    },
    {
      id: "inspector",
      title: inspectorOpen ? "Hide task inspector" : "Show task inspector",
      shortcut: "Ctrl Shift B",
      run: () => {
        setPage("Day plan");
        setInspectorOpen((open) => !open);
      },
    },
    ...state.tasks
      .filter((t) => t.deleted_at == null)
      .map((task) => ({
        id: `task-${task.id}`,
        title: task.title,
        detail:
          state.projects.find((p) => p.id === task.project_id)?.name ?? "Task",
        run: () => {
          setFilter("");
          setPage("Day plan");
          select(task);
        },
      })),
  ];
  const isDayBoard = page === "Day plan" && view === "day";
  const dateInput = (
    <input
      aria-label="Timeline date"
      type="date"
      value={date}
      onChange={(e) => {
        if (e.target.value) setDate(e.target.value);
      }}
    />
  );
  const dateControls = (
    <div
      className="date-controls"
      role="group"
      aria-label="Timeline date controls"
    >
      <button
        className="icon-button"
        aria-label="Previous day"
        onClick={() =>
          setDate(
            addDays(date, view === "week" && page === "Day plan" ? -7 : -1),
          )
        }
      >
        <ChevronLeft size={15} />
      </button>
      {!isDayBoard && dateInput}
      <button
        className="icon-button"
        aria-label="Next day"
        onClick={() =>
          setDate(addDays(date, view === "week" && page === "Day plan" ? 7 : 1))
        }
      >
        <ChevronRight size={15} />
      </button>
      <button
        className="icon-button"
        aria-label="Today"
        title="Go to today and show the current time"
        onClick={() => {
          setDate(localDate(now, timezone));
          setFocusNow((value) => value + 1);
        }}
      >
        <LocateFixed size={14} />
      </button>
    </div>
  );
  const timelineTools = (
    <div className="timeline-tools">
      {page === "Day plan" && (
        <div className="view-toggle" role="group" aria-label="Timeline view">
          <button
            aria-pressed={view === "day"}
            className={view === "day" ? "selected" : ""}
            onClick={() => setView("day")}
          >
            Day
          </button>
          <button
            aria-pressed={view === "week"}
            className={view === "week" ? "selected" : ""}
            onClick={() => setView("week")}
          >
            Week
          </button>
        </div>
      )}
      {isDayBoard && (
        <ActionMenu
          label="Break"
          trigger={
            <>
              <Coffee size={15} /> <span>Break</span>
            </>
          }
          actions={breakPresets.map((preset) => ({
            id: preset.type,
            title: `${preset.title} ${preset.minutes}m`,
            run: () => setModal({ kind: "break", preset: preset.type }),
          }))}
        />
      )}
      {workPage && (
        <button
          className="icon-button"
          aria-label="Review schedule"
          title="Review schedule"
          disabled={state.meta.recovery_required}
          onClick={() => {
            void replan();
          }}
        >
          <CalendarCheck2 size={15} />
        </button>
      )}
      <ActionMenu
        actions={[
          {
            id: "manual",
            title: "Log past work",
            run: () => setModal({ kind: "manual" }),
          },
          {
            id: "event",
            title: "Fixed event",
            run: () => setModal({ kind: "event" }),
          },
          ...(changedPlan
            ? [
                {
                  id: "undo",
                  title: "Undo schedule",
                  run: () =>
                    run({ kind: "undo_plan", audit_id: changedPlan.id }),
                },
              ]
            : []),
        ]}
      />
    </div>
  );
  const inspectorSize = Math.max(232, Math.min(360, inspectorWidth));
  const inspectorDivider = (
    <PaneDivider
      side="inspector"
      value={inspectorSize}
      min={232}
      max={360}
      change={setInspectorWidth}
    />
  );
  const inspector = (
    <TaskInspector
      overdue={selected ? overdue.get(selected.id) : undefined}
      now={now}
      snapshot={snapshot}
      task={selected}
      segment={inspectedSegment}
      edit={(task) => setModal({ kind: "task", task })}
      correct={(segment) => setModal({ kind: "manual", segment })}
      logTime={(task) => setModal({ kind: "manual", task })}
      start={start}
      stop={() => run({ kind: "stop" })}
      busy={pending > 0}
      schedule={(task) => setModal({ kind: "schedule", task })}
      report={() => setPage("Reports")}
      close={() => setInspectorOpen(false)}
      clearSegment={() => setSelectedSegment(null)}
      editProject={(project) => setModal({ kind: "project", project })}
    />
  );
  const dark = appearance === "dark" || (appearance !== "light" && systemDark);
  const recorded = state.segments.reduce((sum, segment) => {
    if (
      (projectFilter && segment.activity.project_id !== projectFilter.id) ||
      segment.superseded ||
      !["confirmed", "approximate"].includes(segment.status) ||
      ["break", "recovery"].includes(segment.activity.category)
    )
      return sum;
    const end = segment.end ?? activeDisplay?.end ?? segment.start;
    return (
      sum +
      Math.max(
        0,
        Math.min(end, snapshot.view_end) -
          Math.max(segment.start, snapshot.view_start),
      )
    );
  }, 0);
  const layout = {
    "--sidebar-size": sidebarOpen && !narrow ? `${sidebarSize}px` : "0px",
    "--inspector-size":
      showInspector && !isDayBoard ? `${inspectorSize}px` : "0px",
    "--inspector-divider": showInspector && !isDayBoard ? "4px" : "0px",
  } as CSSProperties;

  return (
    <div
      className={`app-shell ${sidebarOpen ? "sidebar-open" : ""} ${showInspector ? "inspector-open" : ""}`}
      style={layout}
      onContextMenu={(event) =>
        openTaskCardMenu(
          event,
          event.clientX || event.clientY
            ? { left: event.clientX, top: event.clientY }
            : undefined,
        )
      }
      onKeyDownCapture={(event) => {
        if (
          event.key === "ContextMenu" ||
          (event.shiftKey && event.key === "F10")
        ) {
          openTaskCardMenu(event);
        }
      }}
    >
      {drawer && narrow && (
        <button
          className="sidebar-shade"
          aria-label="Close sidebar"
          onClick={toggleSidebar}
        />
      )}
      {sidebarOpen && (
        <Sidebar
          commands={() => {
            setDrawer(false);
            setCommandsOpen(true);
          }}
          toggleSidebar={toggleSidebar}
          profileName={profile.name}
          openProfiles={() => setModal({ kind: "profiles" })}
          accountName={zohoAccount?.name}
          saving={pending > 0}
          now={now}
          snapshot={snapshot}
          page={page}
          navigate={navigate}
          selected={selected?.id ?? null}
          select={select}
          projectFilter={projectFilter?.id ?? null}
          project={chooseProject}
          searchedTasks={searchedTasks}
          filter={filter}
          setFilter={setFilter}
          createProject={() => setModal({ kind: "project" })}
          manageProjects={() => setModal({ kind: "projects" })}
          editProject={(project, mode) =>
            setModal({ kind: "project", project, mode })
          }
          start={start}
          stop={() => run({ kind: "stop" })}
          busy={pending > 0}
          demo={() => run({ kind: "demo" })}
          date={date}
          menuTaskId={menuTask?.id}
          showTaskMenu={setTaskMenu}
        />
      )}
      {sidebarOpen && !narrow && (
        <PaneDivider
          side="sidebar"
          value={sidebarSize}
          min={177}
          max={sidebarLimit}
          change={setSidebarWidth}
        />
      )}
      <div className="planner-shell" inert={narrow && drawer}>
        <WindowChrome
          sidebarOpen={sidebarOpen}
          inspectorOpen={showInspector}
          inspectorAvailable={workPage}
          toggleSidebar={toggleSidebar}
          dark={dark}
          toggleTheme={() => setAppearance(dark ? "light" : "dark")}
          mobileTimeline={mobileTimeline}
          switchView={
            isDayBoard
              ? () => {
                  setMobileTimeline(!mobileTimeline);
                  if (!mobileTimeline) setFocusNow((value) => value + 1);
                }
              : undefined
          }
          toggleInspector={() => setInspectorOpen((open) => !open)}
          createTask={createTask}
          openZoho={
            zohoAccount ? () => setModal({ kind: "zoho-workspace" }) : undefined
          }
          notify={notify}
        >
          <TimerStrip
            snapshot={snapshot}
            now={now}
            selected={selected}
            start={start}
            busy={pending > 0}
            capture={() => setModal({ kind: "interrupt" })}
            run={run}
          />
        </WindowChrome>
        <div className="workspace-body">
          <main className="workspace-main">
            {!isDayBoard && (
              <header className="workspace-toolbar">
                <h1>{page === "Day plan" ? "Week plan" : page}</h1>
                {projectChip}
                {dateControls}
                <div className="toolbar-spacer" />
                {timelineTools}
              </header>
            )}
            {state.meta.recovery_required && (
              <RecoveryBanner>
                <Clock3 size={17} />
                <div>
                  <strong>
                    {activeDisplay?.cutoffReached
                      ? `${activeDisplay.limitName === "planned finish" ? "Planned finish" : "Deadline"} reached · review the timer gap`
                      : "Timer paused · review a gap"}
                  </strong>
                  <p>
                    {snapshot.active?.activity.title} · Confirmed through{" "}
                    {clock(
                      activeDisplay?.end ?? state.meta.heartbeat,
                      timezone,
                    )}
                    .
                    {activeDisplay?.cutoffReached
                      ? ` You can count work up to the ${activeDisplay.limitName} at ${clock(activeDisplay.cutoff!, timezone)}.`
                      : " Did you keep working?"}
                  </p>
                </div>
                <div className="actions">
                  <button
                    className="button"
                    onClick={() => run({ kind: "resolve_gap", mode: "stop" })}
                  >
                    Discard gap & stop
                  </button>
                  <button
                    className="button"
                    disabled={activeDisplay?.cutoffReached}
                    title={
                      activeDisplay?.cutoffReached
                        ? "Review the gap, then reschedule or extend the timer limit before restarting"
                        : undefined
                    }
                    onClick={() => run({ kind: "resolve_gap", mode: "split" })}
                  >
                    Leave gap & resume now
                  </button>
                  <button
                    className="button"
                    onClick={() =>
                      run({ kind: "resolve_gap", mode: "continue" })
                    }
                  >
                    {activeDisplay?.cutoffReached
                      ? `I worked until the ${activeDisplay.limitName}`
                      : "I worked through it"}
                  </button>
                </div>
              </RecoveryBanner>
            )}
            {isDayBoard && (
              <div
                className={`day-workspace ${mobileTimeline ? "show-timeline" : ""}`}
              >
                <DayBoard
                  projectId={projectFilter?.id}
                  projectChip={projectChip}
                  now={now}
                  dateInput={dateInput}
                  goTo={setDate}
                  toggleDone={(task) =>
                    run({
                      kind: "update_task",
                      id: task.id,
                      status: task.status === "done" ? "open" : "done",
                      reason:
                        task.status === "done"
                          ? "Reopened on the day board"
                          : "Completed on the day board",
                    })
                  }
                  overdue={overdue}
                  snapshot={snapshot}
                  tomorrow={tomorrow.data}
                  date={date}
                  nextDate={nextDate}
                  controls={dateControls}
                  create={createTaskOn}
                  select={select}
                  selected={showInspector ? selected?.id : undefined}
                  start={start}
                  stop={() => run({ kind: "stop" })}
                  busy={pending > 0 || !!proposal}
                  moveTask={moveBoardTask}
                />
                {showInspector && (
                  <div
                    className="day-inspector"
                    style={{ width: inspectorSize }}
                  >
                    {inspectorDivider}
                    {inspector}
                  </div>
                )}
                <section className="day-calendar" aria-label="Timeline">
                  <header className="day-calendar-heading">
                    <h2>Timeline</h2>
                    {mobileTimeline && projectChip}
                    {timelineTools}
                  </header>
                  <div className="workspace-content schedule-content">
                    <Timeline
                      projectId={projectFilter?.id}
                      run={run}
                      busy={pending > 0}
                      snapshot={snapshot}
                      focusNow={focusNow}
                      proposal={proposal}
                      editEvent={(event) => setModal({ kind: "event", event })}
                      propose={propose}
                      notify={notify}
                      task={select}
                      startTask={start}
                      segment={inspectSegment}
                      correct={(segment, proposed, expected) =>
                        setModal({
                          kind: "manual",
                          segment,
                          proposed,
                          expected,
                        })
                      }
                      selectedTaskId={selected?.id}
                      schedule={
                        selected &&
                        selected.status !== "done" &&
                        selected.status !== "blocked" &&
                        !state.meta.recovery_required
                          ? () => setModal({ kind: "schedule", task: selected })
                          : undefined
                      }
                    />
                  </div>
                </section>
              </div>
            )}
            {!isDayBoard && (
              <div
                className={`workspace-content ${page === "Day plan" ? "schedule-content" : "document-content"}`}
              >
                {page === "Day plan" && (
                  <Week
                    projectId={projectFilter?.id}
                    run={run}
                    busy={pending > 0}
                    date={date}
                    focusNow={focusNow}
                    proposal={proposal}
                    propose={propose}
                    notify={notify}
                    task={select}
                    startTask={start}
                    segment={inspectSegment}
                    correct={(segment, proposed, expected) =>
                      setModal({ kind: "manual", segment, proposed, expected })
                    }
                    selectedTaskId={selected?.id}
                  />
                )}
                {page === "Tasks" && (
                  <TaskTable
                    key={JSON.stringify([projectFilter?.id, search])}
                    now={now}
                    snapshot={snapshot}
                    tasks={matchingTasks}
                    selected={selected?.id ?? null}
                    select={select}
                    edit={(task) => setModal({ kind: "task", task })}
                    start={start}
                    stop={() => run({ kind: "stop" })}
                    busy={pending > 0}
                    create={createTask}
                  />
                )}
                {page === "Reports" && (
                  <ReportsPage
                    scope={projectFilter?.id ?? null}
                    chooseProject={chooseProject}
                    snapshot={snapshot}
                    date={date}
                    act={act}
                    notify={notify}
                  />
                )}
                {page === "Activity" && (
                  <ActivityPage
                    projectId={projectFilter?.id}
                    snapshot={snapshot}
                    act={act}
                    correct={(segment) => setModal({ kind: "manual", segment })}
                  />
                )}
                {page === "Integrations" && (
                  <IntegrationsPage
                    snapshot={snapshot}
                    date={date}
                    act={act}
                    notify={notify}
                    refresh={refresh}
                  />
                )}
                {page === "Settings" && (
                  <>
                    <section className="panel padded appearance-settings">
                      <h2>Appearance</h2>
                      <label>
                        Theme
                        <select
                          aria-label="Theme"
                          value={
                            ["light", "dark"].includes(appearance)
                              ? appearance
                              : "system"
                          }
                          onChange={(event) =>
                            setAppearance(event.target.value)
                          }
                        >
                          <option value="system">Follow system</option>
                          <option value="light">Light</option>
                          <option value="dark">Dark</option>
                        </select>
                      </label>
                      <p className="hint">
                        Pane sizes, visibility and selected task are remembered
                        on this device.
                      </p>
                    </section>
                    <SettingsPanel
                      snapshot={snapshot}
                      act={act}
                      notify={notify}
                      manageProjects={() => setModal({ kind: "projects" })}
                    />
                  </>
                )}
              </div>
            )}
            <div className="timer-dock">
              {toast && (
                <div className="toast" role="status">
                  <Check size={16} />
                  <span>{toast}</span>
                  <button
                    className="icon-button"
                    aria-label="Dismiss notification"
                    onClick={() => setToast("")}
                  >
                    <X size={16} />
                  </button>
                </div>
              )}
            </div>
          </main>
          {showInspector && !isDayBoard && (
            <>
              {inspectorDivider}
              {inspector}
            </>
          )}
        </div>
        <footer className="statusbar">
          {overdue.size > 0 && (
            <button className="overdue-count" onClick={() => navigate("Tasks")}>
              <TriangleAlert size={14} />
              {overdue.size} overdue {overdue.size === 1 ? "task" : "tasks"}
            </button>
          )}
          <button onClick={() => navigate("Reports")} title="View daily report">
            <Clock3 size={13} />
            {duration(recorded / 1000)} recorded
          </button>
          <span className="statusbar-zone">{timezone}</span>
        </footer>
      </div>
      {taskMenu && menuTask && !menuBusy && (
        <TaskMenu
          anchor={taskMenu}
          task={menuTask}
          dismiss={dismissTaskMenu}
          edit={() => setModal({ kind: "task", task: menuTask })}
          schedule={() =>
            setModal({ kind: "schedule", task: menuTask, date: taskMenu.date })
          }
          moveDay={() =>
            setModal({
              kind: "move-day",
              task: menuTask,
              sourceDay: taskMenu.date,
            })
          }
          recordTime={() => setModal({ kind: "manual", task: menuTask })}
          moveLater={
            menuTask.status !== "done" &&
            menuTask.settled_at === null &&
            (menuTask.status !== "blocked" || !hasSchedule(menuTask)) &&
            snapshot.active?.activity.task_id !== menuTask.id &&
            state.projects.some(
              (p) => p.id === menuTask.project_id && !p.archived,
            )
              ? () =>
                  void moveBoardTask(
                    menuTask,
                    menuTask.later ? "backlog" : "later",
                  )
              : undefined
          }
          update={run}
          remove={() => setModal({ kind: "delete-task", task: menuTask })}
          publish={
            zohoAccount && !menuTask.external
              ? () => setModal({ kind: "zoho-task", taskId: menuTask.id })
              : undefined
          }
          logTime={
            zohoAccount &&
            (snapshot.task_times[menuTask.id]?.confirmed_millis ?? 0) > 0
              ? () => setModal({ kind: "zoho-time", taskId: menuTask.id })
              : undefined
          }
        />
      )}
      {modal?.kind === "zoho-workspace" && zohoAccount && (
        <ZohoWorkspace
          account={zohoAccount}
          snapshot={snapshot}
          close={() => setModal(null)}
          notify={notify}
          openIntegrations={reviewZohoExports}
          addTask={(title, external) =>
            setModal({ kind: "task", imported: { title, external } })
          }
        />
      )}
      {modal?.kind === "zoho-time" && zohoTask && zohoAccount && (
        <Dialog title="Log general time to Zoho" close={() => setModal(null)}>
          <ZohoTimeReview
            task={zohoTask}
            destination={{ account: zohoAccount }}
            snapshot={snapshot}
            notify={notify}
            openIntegrations={reviewZohoExports}
          />
        </Dialog>
      )}
      {modal?.kind === "zoho-task" && zohoTask && zohoAccount && (
        <PublishZohoTask
          task={zohoTask}
          syncError={modal.syncError}
          connections={snapshot.state.connections}
          account={zohoAccount}
          close={() => setModal(null)}
          notify={notify}
        />
      )}
      {modal?.kind === "move-day" && (
        <MoveDayForm
          task={modal.task}
          snapshot={snapshot}
          destinationDay={modal.destinationDay}
          today={localDate(snapshot.now, timezone)}
          sourceDay={
            modal.sourceDay ??
            (modal.task.planned_start === null
              ? undefined
              : localDate(modal.task.planned_start, timezone))
          }
          close={() => setModal(null)}
          review={(preview, day) => {
            setModal(null);
            propose(preview, day);
          }}
        />
      )}
      {modal?.kind === "schedule" && (
        <ScheduleTaskForm
          snapshot={snapshot}
          task={modal.task}
          date={modal.date ?? date}
          close={() => setModal(null)}
          propose={(preview, revealDate) => {
            setModal(null);
            propose(preview, revealDate);
          }}
        />
      )}
      {modal?.kind === "task" && (
        <TaskForm
          snapshot={snapshot}
          task={modal.task}
          initialProjectId={
            projectFilter?.archived ? undefined : projectFilter?.id
          }
          initialTitle={modal.imported?.title}
          initialExternal={modal.imported?.external}
          act={act}
          zohoAccount={zohoAccount}
          notify={notify}
          syncFailed={(taskId, syncError) =>
            setModal((active) =>
              active === modal
                ? { kind: "zoho-task", taskId, syncError }
                : active,
            )
          }
          close={() => setModal((active) => (active === modal ? null : active))}
          date={modal.date ?? date}
          openLinkedTask={(task) => {
            navigate("Tasks");
            setFilter("");
            select(task);
            setModal(null);
          }}
        />
      )}
      {modal?.kind === "delete-task" && (
        <DeleteTaskDialog
          task={modal.task}
          snapshot={snapshot}
          act={act}
          close={() => setModal(null)}
        />
      )}
      {modal?.kind === "project" && (
        <ProjectForm
          snapshot={snapshot}
          project={modal.project}
          mode={modal.mode}
          act={act}
          close={() => setModal(null)}
        />
      )}
      {modal?.kind === "projects" && (
        <ProjectManager
          snapshot={snapshot}
          create={() => setModal({ kind: "project" })}
          edit={(project, mode) => setModal({ kind: "project", project, mode })}
          close={() => setModal(null)}
        />
      )}
      {modal?.kind === "resume-manually" && (
        <Dialog title="Resume task" close={() => setModal(null)}>
          <Form
            label="Resume now"
            footer={
              <button
                type="button"
                className="button"
                onClick={() => setModal(null)}
              >
                Cancel
              </button>
            }
            submit={async () => {
              await act({
                kind: "resume_task_manually",
                task_id: modal.task.id,
              });
              setModal(null);
            }}
          >
            <h3>{modal.task.title}</h3>
            <p>Stop this session manually.</p>
          </Form>
        </Dialog>
      )}
      {modal?.kind === "interrupt" && (
        <InterruptForm
          snapshot={snapshot}
          act={act}
          close={() => setModal(null)}
        />
      )}
      {modal?.kind === "manual" && (
        <ManualForm
          snapshot={snapshot}
          targetTask={modal.task}
          segment={modal.segment}
          proposed={modal.proposed}
          expected={modal.expected}
          act={act}
          close={() => setModal(null)}
        />
      )}
      {modal?.kind === "break" && (
        <BreakEditor
          snapshot={snapshot}
          date={date}
          preset={modal.preset}
          close={() => setModal(null)}
          propose={(preview) => {
            setModal(null);
            propose(preview);
          }}
        />
      )}
      {modal?.kind === "event" && (
        <EventForm
          snapshot={snapshot}
          event={modal.event}
          act={act}
          close={() => setModal(null)}
        />
      )}
      {modal?.kind === "welcome" && (
        <Welcome
          profileName={profile.id === "work" ? undefined : profile.name}
          snapshot={snapshot}
          act={act}
          close={() => setModal(null)}
        />
      )}
      {modal?.kind === "profiles" && (
        <ProfileDialog
          profiles={profiles}
          snapshot={snapshot}
          saving={pending > 0}
          close={() => setModal(null)}
        />
      )}
      {proposal && (
        <ScheduleReview
          preview={proposal}
          snapshot={snapshot}
          close={() => setProposal(null)}
          notify={notify}
          repreview={async (edit) => {
            const reply = await call({ kind: "preview_timeline", edit });
            const refreshed = reply.preview;
            if (refreshed)
              setProposal((current) =>
                current === proposal ? refreshed : current,
              );
          }}
          apply={async (extendDeadlines) => {
            await act(
              proposal.edit
                ? {
                    kind: "apply_timeline",
                    edit: proposal.edit,
                    anchor: proposal.anchor,
                    extend_deadlines: extendDeadlines,
                    reason: proposal.reason,
                  }
                : {
                    kind: "apply_plan",
                    blocks: proposal.blocks,
                    anchor: proposal.anchor,
                    extend_deadlines: extendDeadlines,
                    reason: proposal.reason,
                  },
              proposal.version,
            );
            const boardStart =
              proposal.edit?.kind === "task_schedule" && !proposal.edit.exact
                ? proposal.task_changes[0]?.planned_start
                : null;
            const bookedDay =
              boardStart != null ? localDate(boardStart, timezone) : null;
            const reveal =
              bookedDay && bookedDay !== date && bookedDay !== nextDate
                ? bookedDay
                : proposalDate;
            if (reveal) {
              setDate(reveal);
              setPage("Day plan");
              setView("day");
              setSelectedSegment(null);
            }
            setProposal(null);
            setProposalDate(null);
            notify("Schedule updated");
          }}
        />
      )}
      {commandsOpen && (
        <CommandPalette
          commands={commands}
          close={() => setCommandsOpen(false)}
        />
      )}
      {closeRequested && (
        <CloseActivityDialog
          close={() => setCloseRequested(false)}
          recoveryRequired={state.meta.recovery_required}
          background={async () => {
            await getCurrentWindow().hide();
            setCloseRequested(false);
          }}
          stop={async () => {
            await act({ kind: "stop" });
            closing.current = true;
            await getCurrentWindow().close();
          }}
        />
      )}
    </div>
  );
}

async function previewBoardMove(
  task: Task,
  destination: BoardDestination,
  remainingSeconds?: number,
) {
  const { preview } = await call({
    kind: "preview_timeline",
    edit: {
      kind: "task_schedule",
      task_id: task.id,
      later: destination === "later" ? true : undefined,
      remaining_seconds: remainingSeconds,
      move_to_day:
        typeof destination === "string" ? undefined : destination.day,
      start: null,
    },
  });
  if (!preview) throw new Error("Could not preview the move.");
  return preview;
}

function MoveDayForm({
  task,
  snapshot,
  today,
  sourceDay,
  destinationDay,
  close,
  review,
}: {
  task: Task;
  snapshot: Snapshot;
  today: string;
  sourceDay?: string;
  destinationDay?: string;
  close: () => void;
  review: (preview: Preview, day: string) => void;
}) {
  const firstDay =
    destinationDay || (sourceDay && sourceDay < today)
      ? today
      : addDays(sourceDay ?? today, 1);
  const [day, setDay] = useState(destinationDay ?? firstDay);
  const effort = useRemainingWork(task, snapshot);
  return (
    <Dialog title="Move to future day" close={close}>
      <Form
        label="Preview move"
        disabled={effort.missing}
        submit={async () =>
          review(await previewBoardMove(task, { day }, effort.seconds), day)
        }
      >
        <h3>{task.title}</h3>
        <label>
          Move to
          <input
            type="date"
            min={firstDay}
            max={addDays(today, 89)}
            required
            value={day}
            onChange={(event) => setDay(event.target.value)}
          />
        </label>
        <div className="actions move-day-shortcuts">
          {Object.entries({ Today: 0, Tomorrow: 1, "In a week": 7 }).map(
            ([label, days]) => {
              const value = addDays(today, days);
              return (
                value >= firstDay && (
                  <button
                    key={label}
                    type="button"
                    className="button small"
                    aria-pressed={day === value}
                    onClick={() => setDay(value)}
                  >
                    {label}
                  </button>
                )
              );
            },
          )}
        </div>
        {effort.field}
        {!effort.required && (
          <p className="hint">
            Remaining work moves to the first available slot.
          </p>
        )}
      </Form>
    </Dialog>
  );
}

function Week({
  projectId,
  run,
  busy,
  date,
  propose,
  notify,
  task,
  startTask,
  segment,
  correct,
  selectedTaskId,
  proposal,
  focusNow,
}: {
  projectId?: string;
  run: (action: Action, expected?: number) => void;
  busy: boolean;
  date: string;
  focusNow: number;
  propose: (preview: Preview) => void;
  notify: (message: string) => void;
  task: (task: Task) => void;
  startTask: (task: Task, expected?: number) => void;
  segment: (segment: Segment) => void;
  correct: CorrectTime;
  selectedTaskId?: string;
  proposal?: Preview | null;
}) {
  const weekday = new Date(`${date}T12:00Z`).getUTCDay();
  const monday = addDays(date, -((weekday + 6) % 7));
  const dates = Array.from({ length: 7 }, (_, i) => addDays(monday, i));
  const queries = useQueries({
    queries: dates.map((d) => ({
      queryKey: ["workspace", d],
      queryFn: async () => (await call({ kind: "snapshot", date: d })).snapshot,
    })),
  });
  return (
    <div className="week-grid">
      {dates.map((day, i) => (
        <section className="week-day" key={day}>
          <header>
            {new Date(`${day}T12:00Z`).toLocaleDateString("en", {
              weekday: "short",
              day: "numeric",
              timeZone: "UTC",
            })}
          </header>
          {queries[i].data ? (
            <Timeline
              projectId={projectId}
              run={run}
              busy={busy}
              snapshot={queries[i].data!}
              focusNow={focusNow}
              proposal={proposal}
              propose={propose}
              notify={notify}
              task={task}
              startTask={startTask}
              segment={segment}
              correct={correct}
              selectedTaskId={selectedTaskId}
              compact
            />
          ) : (
            <p className="hint">Loading…</p>
          )}
        </section>
      ))}
    </div>
  );
}
