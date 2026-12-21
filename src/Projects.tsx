import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { MoreHorizontal } from "lucide-react";
import type { Preview, Project, Snapshot, WorkHours } from "./contracts";
import { call, localInput } from "./api";
import { Dialog, Form, type Act } from "./components";
import { TimePicker } from "./TimePicker";
import { projectHours, weekdays, workTime as time } from "./project-hours";

export type ProjectMode = "edit" | "archive" | "restore";
const minute = (value: string) => {
  const [h, m] = value.split(":").map(Number);
  return h * 60 + m;
};

export function ProjectMenu({
  project,
  busy,
  edit,
}: {
  project: Project;
  busy: boolean;
  edit: (project: Project, mode: ProjectMode) => void;
}) {
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState({ left: 0, top: 0 });
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const close = () => {
    setOpen(false);
    trigger.current?.focus();
  };
  useLayoutEffect(() => {
    if (!open || !trigger.current || !menu.current) return;
    const rect = trigger.current.getBoundingClientRect();
    const bounds = menu.current.getBoundingClientRect();
    setPosition({
      left: Math.max(
        8,
        Math.min(rect.right, window.innerWidth - bounds.width - 8),
      ),
      top: Math.max(
        8,
        Math.min(rect.top, window.innerHeight - bounds.height - 8),
      ),
    });
    menu.current.querySelector<HTMLButtonElement>("button")?.focus();
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const outside = (event: globalThis.PointerEvent) => {
      if (
        event.target instanceof Node &&
        !menu.current?.contains(event.target) &&
        !trigger.current?.contains(event.target)
      )
        setOpen(false);
    };
    const resize = () => setOpen(false);
    document.addEventListener("pointerdown", outside);
    window.addEventListener("resize", resize);
    return () => {
      document.removeEventListener("pointerdown", outside);
      window.removeEventListener("resize", resize);
    };
  }, [open]);
  return (
    <>
      <button
        ref={trigger}
        className="icon-button"
        aria-label={`Project actions for ${project.name}`}
        title={`Project actions for ${project.name}`}
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={busy}
        onClick={() => setOpen(!open)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setOpen(true);
          }
        }}
      >
        <MoreHorizontal size={14} />
      </button>
      {open &&
        createPortal(
          <div
            ref={menu}
            className="task-context-menu"
            role="menu"
            aria-label={`Project actions for ${project.name}`}
            style={position}
            onKeyDown={(e) => {
              if (e.key === "Escape" || e.key === "Tab") {
                if (e.key === "Escape") e.preventDefault();
                close();
              }
              if (["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) {
                e.preventDefault();
                const buttons = [
                  ...menu.current!.querySelectorAll<HTMLButtonElement>(
                    "button",
                  ),
                ];
                const current = buttons.indexOf(
                  document.activeElement as HTMLButtonElement,
                );
                buttons[
                  e.key === "Home"
                    ? 0
                    : e.key === "End"
                      ? buttons.length - 1
                      : (current +
                          (e.key === "ArrowUp" ? -1 : 1) +
                          buttons.length) %
                        buttons.length
                ]?.focus();
              }
            }}
          >
            {[
              { title: "Edit project & working hours", mode: "edit" as const },
              { title: "Archive project", mode: "archive" as const },
            ].map((action) => (
              <button
                role="menuitem"
                key={action.mode}
                onClick={() => {
                  close();
                  edit(project, action.mode);
                }}
              >
                {action.title}
              </button>
            ))}
          </div>,
          document.body,
        )}
    </>
  );
}

export function ProjectManager({
  snapshot,
  edit,
  create,
  close,
}: {
  snapshot: Snapshot;
  edit: (project: Project, mode: ProjectMode) => void;
  create: () => void;
  close: () => void;
}) {
  return (
    <Dialog title="Manage projects" close={close}>
      <p className="hint">
        Archive projects to remove them from active work. Their tasks, time
        records and reports remain available.
      </p>
      <button className="button" onClick={create}>
        Add project
      </button>
      {[false, true].map((archived) => (
        <section className="project-manager-list" key={String(archived)}>
          <h3>{archived ? "Archived projects" : "Active projects"}</h3>
          {snapshot.state.projects
            .filter((p) => p.archived === archived)
            .map((project) => (
              <div className="project-manager-row" key={project.id}>
                <div>
                  <strong>
                    <i style={{ background: project.color }} />
                    {project.name}
                  </strong>
                  <small>{projectHours(project, snapshot)}</small>
                </div>
                <div className="actions">
                  <button
                    className="button"
                    onClick={() => edit(project, "edit")}
                  >
                    Edit {project.name}
                  </button>
                  <button
                    className="button"
                    onClick={() =>
                      edit(project, archived ? "restore" : "archive")
                    }
                  >
                    {archived ? "Restore" : "Archive"} {project.name}
                  </button>
                </div>
              </div>
            ))}
          {!snapshot.state.projects.some((p) => p.archived === archived) && (
            <p className="hint">
              {archived ? "No archived projects." : "No active projects."}
            </p>
          )}
        </section>
      ))}
    </Dialog>
  );
}

export function ProjectForm({
  snapshot,
  project,
  mode = "edit",
  act,
  close,
}: {
  snapshot: Snapshot;
  project?: Project;
  mode?: ProjectMode;
  act: Act;
  close: () => void;
}) {
  const [id] = useState(project?.id ?? crypto.randomUUID());
  const [name, setName] = useState(project?.name ?? "");
  const [color, setColor] = useState(project?.color ?? "#3e8069");
  const archived =
    mode === "archive" || (mode !== "restore" && !!project?.archived);
  const initial = project?.hours ?? snapshot.state.meta.calendar;
  const [hoursMode, setHoursMode] = useState(
    project?.hours
      ? initial.start_minute === 0 && initial.end_minute === 1440
        ? "all_day"
        : "custom"
      : "inherit",
  );
  const [workdays, setWorkdays] = useState(initial.workdays);
  const [start, setStart] = useState(time(initial.start_minute));
  const [end, setEnd] = useState(time(initial.end_minute));
  const [holidays, setHolidays] = useState(
    project?.hours?.holidays.join(", ") ?? "",
  );
  const [rebuild, setRebuild] = useState(true);
  const [reason, setReason] = useState(
    mode === "archive"
      ? "Archived the project after review"
      : mode === "restore"
        ? "Restored the archived project"
        : "Reviewed project details and working hours",
  );
  const [preview, setPreview] = useState<Preview | null>(null);
  const hours: WorkHours | null =
    hoursMode === "inherit"
      ? null
      : {
          workdays,
          start_minute: hoursMode === "all_day" ? 0 : minute(start),
          end_minute: hoursMode === "all_day" ? 1440 : minute(end),
          holidays: holidays
            .split(",")
            .map((d) => d.trim())
            .filter(Boolean),
        };
  const draft: Project = {
    id,
    name,
    color,
    archived,
    hours,
    last_archived_at: project?.last_archived_at ?? null,
  };
  const hoursChanged =
    JSON.stringify(hours) !== JSON.stringify(project?.hours ?? null);
  const replan = !!project && !archived && hoursChanged && rebuild;
  const zone = snapshot.state.meta.calendar.timezone;
  const display = (at: number | null | undefined) =>
    at == null ? "Not scheduled" : localInput(at, zone).replace("T", " ");
  const changes =
    preview?.forecasts.filter((f) => {
      const previous = snapshot.forecast.forecasts.find(
        (old) => old.task_id === f.task_id,
      );
      return (
        f.finish !== previous?.finish ||
        snapshot.state.tasks.find((t) => t.id === f.task_id)?.project_id === id
      );
    }) ?? [];
  return (
    <Dialog
      title={
        mode === "archive"
          ? `Archive ${project?.name}`
          : mode === "restore"
            ? `Restore ${project?.name}`
            : project
              ? "Edit project"
              : "Create a project"
      }
      close={close}
      wide={!!preview}
    >
      <Form
        label={preview ? "Apply project changes" : "Review project changes"}
        disabled={!!preview && replan && preview.conflicts.length > 0}
        submit={async () => {
          if (!preview) {
            const reply = await call({
              kind: "preview_project",
              project: draft,
              replan,
              reason,
            });
            if (!reply.preview) throw new Error("No project review returned");
            setPreview(reply.preview);
          } else {
            await act(
              {
                kind: "save_project",
                project: draft,
                replan,
                reason,
                anchor: preview.anchor,
              },
              preview.version,
            );
            close();
          }
        }}
        footer={
          preview ? (
            <button
              className="button"
              type="button"
              onClick={() => setPreview(null)}
            >
              Back to project settings
            </button>
          ) : undefined
        }
      >
        <fieldset
          disabled={!!preview || mode === "archive"}
          className="project-fields"
        >
          <div className="form-grid">
            <label>
              Project name
              <input
                autoFocus
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <label>
              Project color
              <input
                type="color"
                value={color}
                onChange={(e) => setColor(e.target.value)}
              />
            </label>
          </div>
          <label>
            Working hours
            <select
              aria-label="Working hours"
              value={hoursMode}
              onChange={(e) => {
                setHoursMode(e.target.value);
                if (e.target.value === "all_day")
                  setWorkdays([1, 2, 3, 4, 5, 6, 7]);
              }}
            >
              <option value="inherit">Use workspace hours</option>
              <option value="all_day">All day · 24 hours</option>
              <option value="custom">Custom work period</option>
            </select>
          </label>
          <p className="hint">
            {projectHours(draft, snapshot)} · {zone}. This controls available
            planning time, independently of task deadlines.
          </p>
          {hoursMode !== "inherit" && (
            <>
              <div
                className="workday-options"
                role="group"
                aria-label="Project working days"
              >
                {weekdays.map((day, i) => (
                  <label className="checkbox" key={day}>
                    <input
                      type="checkbox"
                      checked={workdays.includes(i + 1)}
                      onChange={(e) =>
                        setWorkdays(
                          e.target.checked
                            ? [...workdays, i + 1].sort()
                            : workdays.filter((d) => d !== i + 1),
                        )
                      }
                    />
                    {day}
                  </label>
                ))}
              </div>
              {hoursMode === "custom" && (
                <div className="form-grid">
                  <div className="clock-field">
                    <span>Work period starts</span>
                    <TimePicker
                      label="Work period starts"
                      value={start}
                      onChange={setStart}
                    />
                  </div>
                  <div className="clock-field">
                    <span>Work period ends</span>
                    <TimePicker
                      label="Work period ends"
                      value={end}
                      allowEndOfDay
                      onChange={setEnd}
                    />
                  </div>
                </div>
              )}
              {hoursMode === "custom" && minute(end) < minute(start) && (
                <p className="hint">
                  The period continues into the next day. Selected working days
                  identify when it starts.
                </p>
              )}
              <label>
                Additional days off
                <input
                  value={holidays}
                  onChange={(e) => setHolidays(e.target.value)}
                  placeholder="2026-12-25, 2027-01-01"
                />
              </label>
              <p className="hint">
                Workspace holidays also apply. Use dates in YYYY-MM-DD format.
              </p>
            </>
          )}
          {project && hoursChanged && !archived && (
            <label className="checkbox">
              <input
                type="checkbox"
                checked={rebuild}
                onChange={(e) => setRebuild(e.target.checked)}
              />
              Rebuild this project's future schedule
            </label>
          )}
        </fieldset>
        {mode === "archive" && (
          <p>
            {
              snapshot.state.tasks.filter(
                (t) => t.project_id === id && t.deleted_at == null,
              ).length
            }{" "}
            tasks and{" "}
            {
              snapshot.state.segments.filter(
                (s) => s.activity.project_id === id,
              ).length
            }{" "}
            time records will be retained. Archiving stops this project's
            running timer, cancels its pending starts and releases future
            reservations. Tasks keep their status and recorded history. Restore
            it later from Manage projects.
          </p>
        )}
        {mode === "restore" && (
          <p>
            Restoring makes this project available again. Its tasks stay in
            their current status; timers do not restart automatically.
          </p>
        )}
        <label>
          Reason
          <input
            required
            disabled={!!preview}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </label>
        {preview && (
          <section className="project-review">
            <h3>Review project changes</h3>
            <p>
              {draft.name} · {draft.archived ? "Archived" : "Active"} ·{" "}
              {projectHours(draft, snapshot)}
            </p>
            <p className="hint">
              Original commitments and recorded work remain unchanged. Times are
              in {zone}.{" "}
              {replan
                ? "Movable future work in this project is rebuilt; pins and ongoing work keep their boundaries."
                : "Accepted reservations are retained except when archiving this project."}
            </p>
            {preview.warnings.map((warning, i) => (
              <p className="hint" key={i}>
                {warning}
              </p>
            ))}
            {preview.conflicts.map((conflict, i) => (
              <p className="form-error" key={i}>
                {conflict}
              </p>
            ))}
            {changes.length > 0 && (
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Task</th>
                    <th>Previous forecast</th>
                    <th>Revised forecast</th>
                    <th>Due by</th>
                  </tr>
                </thead>
                <tbody>
                  {changes.map((f) => {
                    const task = snapshot.state.tasks.find(
                      (t) => t.id === f.task_id,
                    )!;
                    return (
                      <tr key={f.task_id}>
                        <td>{task.title}</td>
                        <td>
                          {display(
                            snapshot.forecast.forecasts.find(
                              (old) => old.task_id === f.task_id,
                            )?.finish,
                          )}
                        </td>
                        <td>
                          {display(f.finish)}
                          {task.warn_if_overdue &&
                            f.late_seconds > 0 &&
                            preview.blocks.some(
                              (block) =>
                                block.task_id === task.id &&
                                block.end > preview.anchor,
                            ) && (
                              <small className="warning-text">
                                Forecast past due
                              </small>
                            )}
                        </td>
                        <td>{display(task.deadline)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </section>
        )}
      </Form>
    </Dialog>
  );
}
