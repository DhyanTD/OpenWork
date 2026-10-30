import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Clock3,
  PanelLeft,
  PanelRight,
  PanelsTopLeft,
  Plus,
  RotateCcw,
  X,
} from "lucide-react";
import type {
  Action,
  CalendarEvent,
  Preview,
  Segment,
  Snapshot,
  Task,
} from "./contracts";
import { call, clock, duration, localDate, mutate } from "./api";
import {
  EventForm,
  InterruptForm,
  ManualForm,
  ProjectForm,
  SettingsPanel,
  TaskForm,
  Welcome,
} from "./components";
import Timeline, { ScheduleReview } from "./Timeline";
import { ActivityPage, IntegrationsPage, ReportsPage } from "./pages";
import {
  PaneDivider,
  Sidebar,
  TaskInspector,
  TaskTable,
  TimerStrip,
  type Page,
} from "./workspace";

type Modal =
  | { kind: "task"; task?: Task }
  | { kind: "project" }
  | { kind: "interrupt" }
  | { kind: "manual"; segment?: Segment }
  | { kind: "welcome" }
  | { kind: "event"; event?: CalendarEvent };
function addDays(date: string, days: number): string {
  const day = new Date(`${date}T12:00:00Z`);
  day.setUTCDate(day.getUTCDate() + days);
  return day.toISOString().slice(0, 10);
}
function usePreference<T extends string | number | boolean>(
  key: string,
  fallback: T,
) {
  const [value, set] = useState<T>(() => {
    try {
      const saved = JSON.parse(
        localStorage.getItem(`open-work.ui.${key}`) ?? "null",
      ) as T;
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
      localStorage.setItem(`open-work.ui.${key}`, JSON.stringify(value));
    } catch {
      /* The workspace remains usable when preference storage is unavailable. */
    }
  }, [key, value]);
  return [value, set] as const;
}

export default function App() {
  const client = useQueryClient();
  const [page, setPage] = useState<Page>("Day plan");
  const [date, setDate] = useState(localDate());
  const [view, setView] = useState<"day" | "week">("day");
  const [modal, setModal] = useState<Modal | null>(null);
  const [proposal, setProposal] = useState<Preview | null>(null);
  const [toast, setToast] = useState("");
  const [now, setNow] = useState(Date.now());
  const [filter, setFilter] = useState("");
  const [projectFilter, setProjectFilter] = useState<string | null>(null);
  const [selectedId, setSelectedId] = usePreference<string>(
    "selected-task",
    "",
  );
  const [selectedSegment, setSelectedSegment] = useState<Segment | null>(null);
  const [sidebarOpen, setSidebarOpen] = usePreference<boolean>(
    "sidebar-open",
    true,
  );
  const [inspectorOpen, setInspectorOpen] = usePreference<boolean>(
    "inspector-open",
    true,
  );
  const [sidebarWidth, setSidebarWidth] = usePreference<number>(
    "sidebar-width",
    222,
  );
  const [inspectorWidth, setInspectorWidth] = usePreference<number>(
    "inspector-width",
    276,
  );
  const [pending, setPending] = useState(0);
  const current = useRef<Snapshot | null>(null);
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
  if (snapshot) current.current = snapshot;
  const refresh = useCallback(() => {
    void client.invalidateQueries({ queryKey: ["workspace"] });
  }, [client]);
  const notify = useCallback((message: string) => setToast(message), []);
  const act = useCallback(
    async (action: Action) => {
      const latest = current.current;
      if (!latest) throw new Error("Workspace is still loading");
      setPending((n) => n + 1);
      try {
        const reply = await mutate(action, latest);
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
      } catch (error) {
        refresh();
        throw error;
      } finally {
        setPending((n) => n - 1);
      }
    },
    [client, date, refresh],
  );
  const run = (action: Action) => {
    void act(action).catch((e: Error) => notify(e.message));
  };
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
    const quick = listen("quick-interrupt", () =>
      setModal({ kind: "interrupt" }),
    );
    const close = getCurrentWindow().onCloseRequested(async (event) => {
      if (closing.current || !current.current?.active) return;
      event.preventDefault();
      if (
        window.confirm(
          "Keep tracking in the background? Reopen Open Work or use your quick-capture binding to return.",
        )
      ) {
        await getCurrentWindow().hide();
        return;
      }
      if (window.confirm("Stop this activity and close Open Work?")) {
        try {
          await act({ kind: "stop" });
          closing.current = true;
          await getCurrentWindow().close();
        } catch (e) {
          notify(
            e instanceof Error
              ? e.message
              : "Please resolve the timer gap first",
          );
        }
      }
    });
    return () => {
      void quick.then((unlisten) => unlisten());
      void close.then((unlisten) => unlisten());
    };
  }, [act, notify]);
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
      if (reply.preview) setProposal(reply.preview);
    } catch (e) {
      notify(e instanceof Error ? e.message : "Could not compute the schedule");
    }
  }, [notify]);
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
  const tasks = state.tasks
    .filter(
      (t) =>
        (!projectFilter || t.project_id === projectFilter) &&
        t.title.toLowerCase().includes(filter.toLowerCase()),
    )
    .slice(0, 100);
  const selected =
    tasks.find((t) => t.id === selectedId) ??
    tasks.find((t) => t.id === snapshot.active?.activity.task_id) ??
    tasks[0] ??
    null;
  const inspectedSegment = selectedSegment
    ? (state.segments.find((s) => s.id === selectedSegment.id) ??
      selectedSegment)
    : null;
  const workPage = page === "Day plan" || page === "Tasks";
  const showInspector =
    inspectorOpen &&
    (workPage || (page === "Activity" && inspectedSegment !== null));
  const createTask = () =>
    setModal(state.projects.length ? { kind: "task" } : { kind: "project" });
  const start = (task: Task) =>
    run({
      kind: "start",
      activity: {
        task_id: task.id,
        project_id: task.project_id,
        title: task.title,
        category: "focus",
        notes: "",
      },
    });
  const select = (task: Task) => {
    setSelectedId(task.id);
    setSelectedSegment(null);
    setInspectorOpen(true);
  };
  const inspectSegment = (segment: Segment) => {
    setSelectedSegment(segment);
    setInspectorOpen(true);
  };
  const navigate = (next: Page) => {
    setPage(next);
    setProjectFilter(null);
    setSelectedSegment(null);
  };
  const chooseProject = (id: string) => {
    setProjectFilter(id);
    setFilter("");
    setPage("Tasks");
    setSelectedSegment(null);
    setSelectedId(state.tasks.find((t) => t.project_id === id)?.id ?? "");
  };
  const changedPlan = state.audit.filter((a) => a.kind === "apply_plan").at(-1);
  const shifted = snapshot.forecast.forecasts.filter(
    (f) => f.shift_seconds !== 0,
  ).length;
  const risks = snapshot.forecast.forecasts.filter(
    (f) => f.late_seconds > 0,
  ).length;
  const remaining = snapshot.forecast.forecasts.reduce(
    (sum, f) => sum + f.remaining_seconds,
    0,
  );
  const layout = {
    "--sidebar-size": sidebarOpen
      ? `${Math.max(176, Math.min(300, sidebarWidth))}px`
      : "0px",
    "--sidebar-divider": sidebarOpen ? "4px" : "0px",
    "--inspector-size": showInspector
      ? `${Math.max(232, Math.min(360, inspectorWidth))}px`
      : "0px",
    "--inspector-divider": showInspector ? "4px" : "0px",
  } as CSSProperties;

  return (
    <div
      className={`app-shell ${sidebarOpen ? "sidebar-open" : ""} ${showInspector ? "inspector-open" : ""}`}
      style={layout}
    >
      <header className="window-chrome">
        <div className="app-name">
          <PanelsTopLeft size={16} />
          <span>Open Work</span>
        </div>
        <button
          className="icon-button"
          aria-label={sidebarOpen ? "Hide sidebar" : "Show sidebar"}
          title="Toggle sidebar"
          onClick={() => setSidebarOpen(!sidebarOpen)}
        >
          <PanelLeft size={16} />
        </button>
        <span className="chrome-context">
          {state.projects.find((p) => p.id === projectFilter)?.name ??
            "Workspace"}
        </span>
        <div className="chrome-spacer" />
        {workPage && (
          <button
            className="icon-button"
            aria-label={
              showInspector ? "Hide task inspector" : "Show task inspector"
            }
            onClick={() => setInspectorOpen(!inspectorOpen)}
          >
            <PanelRight size={16} />
          </button>
        )}
      </header>
      <div className="workspace-body">
        {sidebarOpen && (
          <Sidebar
            snapshot={snapshot}
            page={page}
            navigate={navigate}
            selected={selected?.id ?? null}
            select={select}
            projectFilter={projectFilter}
            project={chooseProject}
            filter={filter}
            setFilter={setFilter}
            createProject={() => setModal({ kind: "project" })}
            createTask={createTask}
            start={start}
            demo={() => run({ kind: "demo" })}
          />
        )}
        {sidebarOpen && (
          <PaneDivider
            side="sidebar"
            value={Math.max(176, Math.min(300, sidebarWidth))}
            min={176}
            max={300}
            change={setSidebarWidth}
          />
        )}
        <main className="workspace-main">
          <header className="workspace-toolbar">
            <h1>{page === "Day plan" ? "Today" : page}</h1>
            <div className="date-controls">
              <button
                className="icon-button"
                aria-label="Previous day"
                onClick={() =>
                  setDate(
                    addDays(
                      date,
                      view === "week" && page === "Day plan" ? -7 : -1,
                    ),
                  )
                }
              >
                <ChevronLeft size={15} />
              </button>
              <input
                aria-label="Timeline date"
                type="date"
                value={date}
                onChange={(e) => {
                  if (e.target.value) setDate(e.target.value);
                }}
              />
              <button
                className="icon-button"
                aria-label="Next day"
                onClick={() =>
                  setDate(
                    addDays(
                      date,
                      view === "week" && page === "Day plan" ? 7 : 1,
                    ),
                  )
                }
              >
                <ChevronRight size={15} />
              </button>
              <button
                className="text-button"
                onClick={() => setDate(localDate(now, timezone))}
              >
                Today
              </button>
            </div>
            <div className="toolbar-spacer" />
            {page === "Day plan" && (
              <>
                <button
                  className="button small"
                  onClick={() => setModal({ kind: "event" })}
                >
                  Fixed event
                </button>
                <div className="view-toggle">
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
              </>
            )}
            <button
              className="button small"
              onClick={() => setModal({ kind: "manual" })}
              title="Log past work"
            >
              <Clock3 size={13} />
              <span>Log past work</span>
            </button>
            <button className="button small" onClick={createTask}>
              <Plus size={13} />
              New task
            </button>
            <button
              className="button small"
              disabled={state.meta.recovery_required}
              onClick={() => setModal({ kind: "interrupt" })}
            >
              Capture
            </button>
          </header>
          {state.meta.recovery_required && (
            <div className="recovery-banner" role="alert">
              <Clock3 size={17} />
              <div>
                <strong>Review a gap in the timer</strong>
                <p>
                  Last heartbeat {clock(state.meta.heartbeat, timezone)}.
                  Unreviewed time has not been assumed to be work.
                </p>
              </div>
              <div className="actions">
                <button
                  className="button"
                  onClick={() => run({ kind: "resolve_gap", mode: "stop" })}
                >
                  Stop at heartbeat
                </button>
                <button
                  className="button"
                  onClick={() => run({ kind: "resolve_gap", mode: "split" })}
                >
                  Leave gap & resume now
                </button>
                <button
                  className="button"
                  onClick={() => run({ kind: "resolve_gap", mode: "continue" })}
                >
                  I worked through it
                </button>
              </div>
            </div>
          )}
          {workPage && (
            <div className="schedule-notice">
              <RotateCcw size={14} />
              <span>
                {shifted
                  ? `${shifted} task forecasts shifted`
                  : "Forecasts use current estimates and working hours"}
                {risks > 0 && ` · ${risks} beyond deadline`}
              </span>
              <div className="toolbar-spacer" />
              {changedPlan && (
                <button
                  className="text-button"
                  onClick={() =>
                    run({ kind: "undo_plan", audit_id: changedPlan.id })
                  }
                >
                  Undo schedule
                </button>
              )}
              <button
                className="text-button"
                disabled={state.meta.recovery_required}
                onClick={() => {
                  void replan();
                }}
              >
                Review schedule
                <ChevronRight size={14} />
              </button>
            </div>
          )}
          <div
            className={`workspace-content ${page === "Day plan" ? "schedule-content" : "document-content"}`}
          >
            {page === "Day plan" && (
              <>
                {view === "day" ? (
                  <Timeline
                    snapshot={snapshot}
                    editEvent={(event) => setModal({ kind: "event", event })}
                    propose={setProposal}
                    notify={notify}
                    task={select}
                    segment={inspectSegment}
                    selectedTaskId={selected?.id}
                  />
                ) : (
                  <Week
                    date={date}
                    propose={setProposal}
                    notify={notify}
                    task={select}
                    segment={inspectSegment}
                    selectedTaskId={selected?.id}
                  />
                )}
              </>
            )}
            {page === "Tasks" && (
              <TaskTable
                snapshot={snapshot}
                tasks={tasks}
                selected={selected?.id ?? null}
                select={select}
                edit={(task) => setModal({ kind: "task", task })}
                start={start}
                create={createTask}
              />
            )}
            {page === "Reports" && (
              <ReportsPage
                snapshot={snapshot}
                date={date}
                act={act}
                notify={notify}
              />
            )}
            {page === "Activity" && (
              <ActivityPage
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
              <SettingsPanel snapshot={snapshot} act={act} notify={notify} />
            )}
          </div>
          <TimerStrip
            snapshot={snapshot}
            now={now}
            selected={selected}
            start={start}
            capture={() => setModal({ kind: "interrupt" })}
            run={run}
          />
        </main>
        {showInspector && (
          <>
            <PaneDivider
              side="inspector"
              value={Math.max(232, Math.min(360, inspectorWidth))}
              min={232}
              max={360}
              change={setInspectorWidth}
            />
            <TaskInspector
              snapshot={snapshot}
              task={selected}
              segment={inspectedSegment}
              edit={(task) => setModal({ kind: "task", task })}
              correct={(segment) => setModal({ kind: "manual", segment })}
              start={start}
              report={() => setPage("Reports")}
              clearSegment={() => setSelectedSegment(null)}
            />
          </>
        )}
      </div>
      <footer className="statusbar">
        <span className="local-status">
          <i />
          {pending > 0 ? "Saving…" : "Saved locally"}
        </span>
        <span>
          {state.tasks.filter((t) => t.status !== "done").length} open tasks
        </span>
        <span>Remaining {duration(remaining)}</span>
        <span className={risks ? "warning-text" : ""}>
          {risks ? `${risks} deadline risks` : "No deadline overruns"}
        </span>
        <span className="statusbar-zone">{timezone}</span>
      </footer>
      {modal?.kind === "task" && (
        <TaskForm
          snapshot={snapshot}
          task={modal.task}
          act={act}
          close={() => setModal(null)}
        />
      )}
      {modal?.kind === "project" && (
        <ProjectForm act={act} close={() => setModal(null)} />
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
          segment={modal.segment}
          act={act}
          close={() => setModal(null)}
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
        <Welcome snapshot={snapshot} act={act} close={() => setModal(null)} />
      )}
      {proposal && (
        <ScheduleReview
          preview={proposal}
          snapshot={snapshot}
          close={() => setProposal(null)}
          apply={async () => {
            await act({
              kind: "apply_plan",
              blocks: proposal.blocks,
              anchor: proposal.anchor,
              reason: proposal.reason,
            });
            setProposal(null);
            notify("Revised plan applied. Commitments preserved.");
          }}
        />
      )}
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
  );
}

function Week({
  date,
  propose,
  notify,
  task,
  segment,
  selectedTaskId,
}: {
  date: string;
  propose: (preview: Preview) => void;
  notify: (message: string) => void;
  task: (task: Task) => void;
  segment: (segment: Segment) => void;
  selectedTaskId?: string;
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
              snapshot={queries[i].data!}
              propose={propose}
              notify={notify}
              task={task}
              segment={segment}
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
