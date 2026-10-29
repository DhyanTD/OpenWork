import { useCallback, useEffect, useRef, useState } from "react";
import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock3,
  FileText,
  Flag,
  History,
  Leaf,
  ListTodo,
  MoreHorizontal,
  Play,
  Plug,
  Plus,
  Settings,
  ShieldCheck,
  Square,
  WifiOff,
  X,
  Zap,
  ArrowUpRight,
  RotateCcw,
} from "lucide-react";
import type {
  Action,
  Preview,
  Segment,
  Snapshot,
  Task,
  CalendarEvent,
} from "./contracts";
import { call, clock, duration, localDate, mutate } from "./api";
import {
  Empty,
  EventForm,
  InterruptForm,
  ManualForm,
  Metric,
  ProjectForm,
  SettingsPanel,
  TaskForm,
  Welcome,
} from "./components";
import Timeline, { ScheduleReview } from "./Timeline";
import { ActivityPage, IntegrationsPage, ReportsPage } from "./pages";
const nav = [
  { name: "Day plan", icon: CalendarDays },
  { name: "Tasks", icon: ListTodo },
  { name: "Reports", icon: FileText },
  { name: "Activity", icon: History },
  { name: "Integrations", icon: Plug },
  { name: "Settings", icon: Settings },
] as const;
type Page = (typeof nav)[number]["name"];
type Modal =
  | { kind: "task"; task?: Task }
  | { kind: "project" }
  | { kind: "interrupt" }
  | { kind: "manual"; segment?: Segment }
  | { kind: "welcome" }
  | { kind: "event"; event?: CalendarEvent };
function addDays(date: string, days: number): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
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
    },
    [client, date],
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
  async function replan() {
    try {
      const r = await call({
        kind: "preview",
        anchor: Date.now(),
        blocks: snapshot?.state.meta.plan.filter((b) => b.pinned) ?? [],
        reason: "Replanned remaining work",
      });
      if (r.preview) setProposal(r.preview);
    } catch (e) {
      notify(e instanceof Error ? e.message : "Could not compute the schedule");
    }
  }
  const title =
    page === "Day plan"
      ? "Your day, in perspective."
      : {
          Tasks: "Work worth keeping track of.",
          Reports: "The day, accounted for.",
          Activity: "A record you can explain.",
          Integrations: "Your work, connected.",
          Settings: "Make it fit your workday.",
        }[page];
  if (!snapshot)
    return (
      <div className="boot">
        <div className="wordmark">
          ow<span>open work</span>
        </div>
        <h1>
          {workspace.error
            ? "Could not open your workspace"
            : "Opening your workspace…"}
        </h1>
        <p>{workspace.error?.message ?? "Reading local data."}</p>
        {workspace.error && (
          <>
            <button
              className="button"
              onClick={() => {
                void workspace.refetch();
              }}
            >
              Try again
            </button>
            <p className="hint">
              For browser development, use pnpm dev:browser. The packaged app
              works offline.
            </p>
          </>
        )}
      </div>
    );
  const state = snapshot.state;
  const active = snapshot.active;
  const timezone = state.meta.calendar.timezone;
  const seconds = (s: Segment) =>
    Math.max(
      0,
      ((s.end ?? (state.meta.recovery_required ? state.meta.heartbeat : now)) -
        s.start) /
        1000,
    );
  const focused = state.segments
    .filter((s) => s.activity.category === "focus")
    .reduce((sum, s) => sum + seconds(s), 0);
  const interrupted = state.segments
    .filter((s) => ["support", "hotfix"].includes(s.activity.category))
    .reduce((sum, s) => sum + seconds(s), 0);
  const remaining = snapshot.forecast.forecasts.reduce(
    (sum, f) => sum + f.remaining_seconds,
    0,
  );
  const risk = snapshot.forecast.forecasts.filter(
    (f) => f.late_seconds > 0,
  ).length;
  const tasks = state.tasks
    .filter(
      (t) =>
        (!projectFilter || t.project_id === projectFilter) &&
        t.title.toLowerCase().includes(filter.toLowerCase()),
    )
    .slice(0, 100);
  const newTask = () =>
    setModal(state.projects.length ? { kind: "task" } : { kind: "project" });
  const changedPlan = state.audit.filter((a) => a.kind === "apply_plan").at(-1);
  return (
    <div className="app-shell">
      <aside className="sidebar">
        <a
          className="brand"
          href="#"
          onClick={(e) => {
            e.preventDefault();
            setPage("Day plan");
          }}
        >
          <span className="brand-mark">w</span>
          <span>
            open work<small>ROOM FOR THE REAL DAY</small>
          </span>
        </a>
        <div className="workspace-name">
          <span className="workspace-avatar">W</span>
          <span>
            My workspace<small>Personal · on this device</small>
          </span>
          <MoreHorizontal size={16} />
        </div>
        <span className="nav-label">WORKSPACE</span>
        <nav>
          {nav.map(({ name, icon: Icon }) => (
            <button
              key={name}
              className={page === name ? "selected" : ""}
              onClick={() => {
                setPage(name);
                setProjectFilter(null);
              }}
            >
              <Icon size={19} />
              <span>{name}</span>
              {name === "Tasks" && (
                <small>
                  {state.tasks.filter((t) => t.status !== "done").length}
                </small>
              )}
              {name === "Day plan" && <span className="nav-selected-dot" />}
            </button>
          ))}
        </nav>
        <div className="project-nav">
          <div className="nav-label">
            YOUR PROJECTS
            <button
              className="sidebar-icon"
              aria-label="Add project"
              onClick={() => setModal({ kind: "project" })}
            >
              <Plus size={15} />
            </button>
          </div>
          {state.projects.map((p) => (
            <button
              key={p.id}
              onClick={() => {
                setPage("Tasks");
                setProjectFilter(p.id);
                setFilter("");
              }}
            >
              <i style={{ background: p.color }} />
              {p.name}
              <small>
                {
                  state.tasks.filter(
                    (t) => t.project_id === p.id && t.status !== "done",
                  ).length
                }
              </small>
            </button>
          ))}
          {!state.projects.length && (
            <button onClick={() => setModal({ kind: "project" })}>
              <Plus size={14} />
              Create your first project
            </button>
          )}
        </div>
        <div className="sidebar-bottom">
          <div className="local-note">
            <ShieldCheck size={17} />
            <span>
              Yours, on this device<small>Local first. Always available.</small>
            </span>
          </div>
          <button
            className="profile-button"
            onClick={() => setPage("Settings")}
          >
            <span className="profile-avatar">ME</span>
            <span>
              Personal workspace<small>No account needed</small>
            </span>
            <Settings size={16} />
          </button>
        </div>
      </aside>
      <main className="main">
        <header className="topbar">
          <div className="breadcrumb">
            Workspace <span>/</span> <strong>{page}</strong>
          </div>
          <div className="topbar-right">
            <span className="saved-status">
              <i />
              Saved locally
            </span>
            <span className="date-today">
              {new Intl.DateTimeFormat("en", {
                timeZone: timezone,
                month: "short",
                day: "numeric",
                year: "numeric",
              }).format(now)}
            </span>
          </div>
        </header>
        <div className="main-content">
          <div className="page-heading">
            <div>
              <div className="eyebrow">
                {page === "Day plan"
                  ? new Intl.DateTimeFormat("en", {
                      weekday: "long",
                      day: "numeric",
                      month: "long",
                      timeZone: "UTC",
                    }).format(new Date(`${date}T12:00Z`))
                  : "OPEN WORK / " + page.toUpperCase()}
              </div>
              <h1>{title}</h1>
              <p>
                {page === "Day plan"
                  ? "A place for your plans. A record of everything in between."
                  : "Your actual work, commitments and context stay together."}
              </p>
            </div>
            <div className="actions">
              <button
                className="button"
                onClick={() => setModal({ kind: "manual" })}
              >
                <Clock3 size={16} />
                Log past work
              </button>
              <button className="button primary" onClick={newTask}>
                <Plus size={17} />
                New task
              </button>
            </div>
          </div>
          {state.meta.recovery_required && (
            <div className="recovery-banner" role="alert">
              <Clock3 size={20} />
              <div>
                <strong>Review a gap in the timer</strong>
                <p>
                  The last confirmed heartbeat was{" "}
                  {clock(state.meta.heartbeat, timezone)}. This gap has not been
                  assumed to be work.
                </p>
              </div>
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
          )}
          {active && (
            <section className="active-bar">
              <span className="pulse" />
              <div>
                <small>
                  {active.activity.category === "focus"
                    ? "IN FOCUS"
                    : active.activity.category.toUpperCase()}
                </small>
                <strong>{active.activity.title}</strong>
              </div>
              <span className="active-timer">
                {duration(seconds(active))}
                <small>
                  {String(Math.floor(seconds(active)) % 60).padStart(2, "0")}s
                </small>
              </span>
              {state.meta.resume_stack.length > 0 && (
                <button
                  className="button"
                  onClick={() =>
                    run({ kind: "finish", resume: true, recovery: false })
                  }
                >
                  <Play size={14} />
                  Resume previous
                </button>
              )}
              {active.interruption_id &&
                active.activity.category !== "recovery" && (
                  <button
                    className="button"
                    onClick={() =>
                      run({ kind: "finish", resume: false, recovery: true })
                    }
                  >
                    Record recovery
                  </button>
                )}
              <button
                className="button"
                onClick={() => setModal({ kind: "interrupt" })}
              >
                <Zap size={15} />
                Interrupt
              </button>
              <button
                className="active-stop"
                aria-label="Stop current activity"
                onClick={() => run({ kind: "stop" })}
              >
                <Square size={17} />
              </button>
            </section>
          )}
          {(page === "Day plan" || page === "Tasks") && (
            <>
              <div className="metrics">
                <Metric
                  label="Focus time"
                  value={duration(focused)}
                  note="Actual task work today"
                  icon={<Leaf size={17} />}
                />
                <Metric
                  label="Interruptions"
                  value={duration(interrupted)}
                  note={`${state.interruptions.filter((i) => localDate(i.start, timezone) === date).length} captured · context kept`}
                  icon={<Zap size={17} />}
                />
                <Metric
                  label="Remaining work"
                  value={duration(remaining)}
                  note={`${state.tasks.filter((t) => t.status === "open").length} tasks across your projects`}
                  icon={<Clock3 size={17} />}
                />
                <Metric
                  label="Deadline outlook"
                  value={risk ? `${risk} at risk` : "On track"}
                  note={
                    risk
                      ? "Forecast exceeds agreed deadline"
                      : "Based on your current estimates"
                  }
                  icon={<Flag size={17} />}
                />
              </div>
              <div className="work-area">
                <section className="panel task-panel">
                  <div className="section-heading">
                    <h2>
                      Your tasks{" "}
                      <span className="count">
                        {state.tasks.filter((t) => t.status === "open").length}
                      </span>
                    </h2>
                    <button
                      className="icon-button"
                      aria-label="New task"
                      onClick={newTask}
                    >
                      <Plus size={19} />
                    </button>
                  </div>
                  <input
                    className="task-search"
                    aria-label="Find a task"
                    placeholder="Find a task…"
                    value={filter}
                    onChange={(e) => setFilter(e.target.value)}
                  />
                  {tasks.length ? (
                    <div className="task-list">
                      {tasks.map((t) => {
                        const project = state.projects.find(
                          (p) => p.id === t.project_id,
                        );
                        const forecast = snapshot.forecast.forecasts.find(
                          (f) => f.task_id === t.id,
                        );
                        return (
                          <article
                            className={`task-card ${active?.activity.task_id === t.id ? "is-active" : ""}`}
                            key={t.id}
                          >
                            <div className="task-meta">
                              <span className="project-label">
                                <i style={{ background: project?.color }} />
                                {project?.name}
                              </span>
                              <button
                                aria-label={`Edit ${t.title}`}
                                className="icon-button"
                                onClick={() =>
                                  setModal({ kind: "task", task: t })
                                }
                              >
                                <MoreHorizontal size={16} />
                              </button>
                            </div>
                            <button
                              className="task-title"
                              onClick={() =>
                                setModal({ kind: "task", task: t })
                              }
                            >
                              {t.status === "done" && <Check size={15} />}
                              {t.title}
                            </button>
                            <div className="task-card-footer">
                              <span className="task-effort">
                                <Clock3 size={13} />
                                {duration(
                                  forecast?.remaining_seconds ??
                                    t.estimate_seconds,
                                )}
                              </span>
                              <span className={`priority ${t.priority}`}>
                                {t.priority}
                              </span>
                              {t.status !== "done" && (
                                <button
                                  className="start-task"
                                  aria-label={`Start ${t.title}`}
                                  disabled={state.meta.recovery_required}
                                  onClick={() =>
                                    run({
                                      kind: "start",
                                      activity: {
                                        task_id: t.id,
                                        project_id: t.project_id,
                                        title: t.title,
                                        category: "focus",
                                        notes: "",
                                      },
                                    })
                                  }
                                >
                                  <Play size={14} fill="currentColor" />
                                </button>
                              )}
                            </div>
                            {forecast?.remaining_seconds === 0 &&
                              t.status !== "done" && (
                                <small className="warning-text">
                                  Estimate used. Complete or re-estimate.
                                </small>
                              )}
                          </article>
                        );
                      })}
                    </div>
                  ) : (
                    <Empty
                      title="Start with one task"
                      text="Give it an estimate. Leave room for everything else."
                      action={
                        <button className="button small" onClick={newTask}>
                          <Plus size={14} />
                          Add task
                        </button>
                      }
                    />
                  )}
                  <div className="task-panel-footer">
                    <span>Plans change. Keep the context.</span>
                    {state.tasks.length === 0 && (
                      <button
                        className="text-button"
                        onClick={() => run({ kind: "demo" })}
                      >
                        Explore an example day <ArrowUpRight size={13} />
                      </button>
                    )}
                  </div>
                </section>
                <section className="panel timeline-panel">
                  <div className="timeline-toolbar">
                    <div className="date-controls">
                      <button
                        className="icon-button"
                        aria-label="Previous day"
                        onClick={() =>
                          setDate(addDays(date, view === "day" ? -1 : -7))
                        }
                      >
                        <ChevronLeft size={17} />
                      </button>
                      <button
                        className="today-button"
                        onClick={() => setDate(localDate(now, timezone))}
                      >
                        Today
                      </button>
                      <button
                        className="icon-button"
                        aria-label="Next day"
                        onClick={() =>
                          setDate(addDays(date, view === "day" ? 1 : 7))
                        }
                      >
                        <ChevronRight size={17} />
                      </button>
                      <input
                        aria-label="Timeline date"
                        type="date"
                        value={date}
                        onChange={(e) => setDate(e.target.value)}
                      />
                    </div>
                    <button
                      className="button small"
                      onClick={() => setModal({ kind: "event" })}
                    >
                      <Plus size={13} />
                      Fixed event
                    </button>
                    <div className="view-toggle">
                      <button
                        className={view === "day" ? "selected" : ""}
                        onClick={() => setView("day")}
                      >
                        Day
                      </button>
                      <button
                        className={view === "week" ? "selected" : ""}
                        onClick={() => setView("week")}
                      >
                        Week
                      </button>
                    </div>
                    <button
                      className="button small"
                      onClick={() => {
                        void replan();
                      }}
                    >
                      <RotateCcw size={14} />
                      Review schedule
                    </button>
                  </div>
                  {view === "day" ? (
                    <Timeline
                      snapshot={snapshot}
                      editEvent={(event) => setModal({ kind: "event", event })}
                      propose={setProposal}
                      notify={notify}
                      task={(task) => setModal({ kind: "task", task })}
                    />
                  ) : (
                    <Week
                      date={date}
                      notify={notify}
                      propose={setProposal}
                      task={(task) => setModal({ kind: "task", task })}
                    />
                  )}
                  <div className="timeline-footer">
                    <span>
                      <i className="legend planned-legend" />
                      Planned
                    </span>
                    <span>
                      <i className="legend actual-legend" />
                      Actual
                    </span>
                    <span>
                      <i className="legend interruption-legend" />
                      Interruption
                    </span>
                    <small>{timezone} · 5-minute snap</small>
                  </div>
                </section>
              </div>
              <div className="day-notes">
                <section>
                  <span className="insight-icon">
                    <Leaf size={20} />
                  </span>
                  <div>
                    <h3>Give the unexpected a place.</h3>
                    <p>
                      Support calls and hotfixes are work too. Capture them so
                      your day tells the whole story.
                    </p>
                  </div>
                  <button
                    className="button"
                    onClick={() => setModal({ kind: "interrupt" })}
                  >
                    <Zap size={15} />
                    Capture interruption
                  </button>
                </section>
                {changedPlan && (
                  <button
                    className="text-button"
                    onClick={() =>
                      run({ kind: "undo_plan", audit_id: changedPlan.id })
                    }
                  >
                    <RotateCcw size={14} />
                    Undo last schedule change
                  </button>
                )}
              </div>
            </>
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
          <footer className="app-footer">
            <span>
              <WifiOff size={13} />
              Works offline. Your data stays here.
            </span>
            <span>Open Work · v0.1.0</span>
          </footer>
        </div>
      </main>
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
          <Check size={17} />
          <span>{toast}</span>
          <button
            aria-label="Dismiss notification"
            onClick={() => setToast("")}
          >
            <X size={17} />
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
}: {
  date: string;
  propose: (p: Preview) => void;
  notify: (s: string) => void;
  task: (t: Task) => void;
}) {
  const day = new Date(`${date}T12:00Z`).getUTCDay();
  const monday = addDays(date, -((day + 6) % 7));
  const dates = Array.from({ length: 7 }, (_, i) => addDays(monday, i));
  const queries = useQueries({
    queries: dates.map((d) => ({
      queryKey: ["workspace", d],
      queryFn: async () => (await call({ kind: "snapshot", date: d })).snapshot,
    })),
  });
  return (
    <div className="week-grid">
      {dates.map((d, i) => (
        <section className="week-day" key={d}>
          <header>
            {new Date(`${d}T12:00Z`).toLocaleDateString("en", {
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
              compact
            />
          ) : (
            <p>Loading…</p>
          )}
        </section>
      ))}
    </div>
  );
}
