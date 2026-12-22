import {
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
  type FormEvent,
} from "react";
import { DateTimeField, TimePicker } from "./TimePicker";
import { projectHours } from "./project-hours";
import { ZohoTaskPicker } from "./ZohoTasks";
import { useZohoPublication, type ZohoSyncError } from "./useZohoPublication";
import {
  clipboardImageFiles,
  hasDesktopImageClipboard,
  readDesktopClipboardImage,
  readTaskImage,
  TaskImages,
  taskImageAccept,
  useTaskImages,
} from "./TaskImages";
import {
  X,
  Plus,
  ArrowUpRight,
  Check,
  Download,
  ImagePlus,
  AlertTriangle,
} from "lucide-react";
import type {
  Action,
  Activity,
  Calendar,
  CalendarEvent,
  ExternalTask,
  OutsideHours,
  Segment,
  Snapshot,
  Task,
  TaskImage,
  TimerMode,
  ZohoAccount,
} from "./contracts";
import { clock, instant, localInput, localDate, duration, call } from "./api";
import { taskRecordings } from "./task-time";
import type { TimeRange } from "./timeline-gestures";
export type Act = (
  action: Action,
  expected?: number,
  images?: TaskImage[],
) => Promise<Task | undefined>;
export function Dialog({
  title,
  children,
  close,
  cancel = close,
  action,
  wide = false,
}: {
  title: string;
  children: ReactNode;
  close: () => void;
  cancel?: () => void;
  action?: ReactNode;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    // React mounts fields before showModal, so autofocus alone can run while
    // the dialog is still closed. Focus after opening for native keyboard use.
    dialog
      ?.querySelector<HTMLElement>(
        "[data-autofocus], input:not([type='checkbox']):not([type='hidden']), textarea, select",
      )
      ?.focus();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      className={wide ? "modal wide" : "modal"}
      onCancel={(event) => {
        event.preventDefault();
        cancel();
      }}
      onKeyDown={(event) => {
        if (
          cancel !== close &&
          event.key === "Escape" &&
          !event.defaultPrevented
        ) {
          // A search input can consume Escape before the browser sends cancel.
          event.preventDefault();
          cancel();
        }
      }}
    >
      <header>
        <h2 id={titleId}>{title}</h2>
        <div className="actions">
          {action}
          <button
            type="button"
            className="icon-button"
            aria-label="Close dialog"
            onClick={close}
          >
            <X size={19} />
          </button>
        </div>
      </header>
      {children}
    </dialog>
  );
}
export function Form({
  children,
  submit,
  label = "Save",
  footer,
  disabled = false,
  hidden,
  className,
}: {
  children: ReactNode;
  submit: () => Promise<void>;
  label?: string;
  footer?: ReactNode;
  disabled?: boolean;
  hidden?: boolean;
  className?: string;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await submit();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save");
    } finally {
      setBusy(false);
    }
  }
  return (
    <form
      className={className}
      hidden={hidden}
      onSubmit={(e) => {
        void save(e);
      }}
    >
      {children}
      {error && (
        <p role="alert" className="form-error">
          {error}
        </p>
      )}
      <footer>
        {footer}
        <button
          className="button primary"
          disabled={busy || disabled}
          type="submit"
        >
          {busy ? "Saving…" : label}
          <ArrowUpRight size={16} />
        </button>
      </footer>
    </form>
  );
}
function completeDateTime(value: string) {
  const [date, time] = value.split("T");
  return Boolean(date && time);
}

export function OutsideHoursNotice({
  slot,
  timezone,
  checked,
  disabled,
  onChange,
}: {
  slot: OutsideHours;
  timezone: string;
  checked: boolean;
  disabled: boolean;
  onChange?: (checked: boolean) => void;
}) {
  const dayTime = new Intl.DateTimeFormat("en", {
    timeZone: timezone,
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const sameDay =
    localDate(slot.start, timezone) === localDate(slot.finish, timezone);
  return (
    <div className="hours-notice">
      <div role="status">
        <strong>
          <AlertTriangle size={15} aria-hidden="true" /> Outside working hours
        </strong>
        <div className="hours-time">
          {dayTime.format(slot.start)} →{" "}
          {sameDay
            ? localInput(slot.finish, timezone).slice(11)
            : dayTime.format(slot.finish)}
        </div>
      </div>
      {onChange ? (
        <label className="checkbox">
          <input
            type="checkbox"
            checked={checked}
            disabled={disabled}
            onChange={(e) => onChange(e.target.checked)}
          />
          Allow for this task only
        </label>
      ) : (
        <span>Regular hours stay unchanged.</span>
      )}
    </div>
  );
}

export function TaskForm({
  snapshot,
  task,
  initialProjectId,
  act,
  close,
  date,
  initialTitle,
  initialExternal,
  zohoAccount,
  notify,
  syncFailed,
  openLinkedTask,
}: {
  snapshot: Snapshot;
  task?: Task;
  initialProjectId?: string;
  initialTitle?: string;
  initialExternal?: ExternalTask;
  zohoAccount?: ZohoAccount | null;
  notify: (message: string) => void;
  syncFailed: (taskId: string, error: ZohoSyncError) => void;
  act: Act;
  close: () => void;
  date?: string;
  openLinkedTask: (task: Task) => void;
}) {
  const forecast = snapshot.forecast.forecasts.find(
    (f) => f.task_id === task?.id,
  );
  const [title, setTitle] = useState(task?.title ?? initialTitle ?? "");
  const [pickingZoho, setPickingZoho] = useState(false);
  const [external, setExternal] = useState(initialExternal);
  const [syncToZoho, setSyncToZoho] = useState(false);
  const canSync = !!zohoAccount && !task && !external;
  const sync = canSync && syncToZoho;
  const { fields, destination, publish } = useZohoPublication(
    zohoAccount,
    snapshot.state.connections,
    sync,
  );
  const titleField = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!pickingZoho) titleField.current?.focus();
  }, [pickingZoho]);
  const [description, setDescription] = useState(task?.description ?? "");
  const [descriptionOpen, setDescriptionOpen] = useState(true);
  const savedImages = useTaskImages(task);
  const [imageDraft, setImageDraft] = useState<TaskImage[]>();
  const [imageError, setImageError] = useState("");
  const [readingImages, setReadingImages] = useState(false);
  const imageInput = useRef<HTMLInputElement>(null);
  const images = imageDraft ?? savedImages.data ?? [];
  const imageControlsReady = !readingImages && (!task || !!savedImages.data);

  const desktopClipboard = hasDesktopImageClipboard();

  async function addImages(count: number, read: () => Promise<TaskImage[]>) {
    if (!count || readingImages) return;
    setReadingImages(true);
    setImageError("");
    try {
      const previous =
        imageDraft ??
        savedImages.data ??
        (task
          ? ((await savedImages.refetch({ throwOnError: true })).data ?? [])
          : []);
      if (count + previous.length > 4) {
        throw new Error("Attach up to 4 images per task.");
      }
      const added = await read();
      if (!added.length) throw new Error("Copy an image before pasting.");
      setImageDraft([...previous, ...added]);
    } catch (error) {
      setImageError(
        typeof error === "string"
          ? error
          : error instanceof Error
            ? error.message
            : "Could not attach the image.",
      );
    } finally {
      setReadingImages(false);
    }
  }

  function addFiles(files: File[]) {
    void addImages(files.length, () => Promise.all(files.map(readTaskImage)));
  }
  const taskNameId = useId();
  const descriptionId = useId();
  const [project, setProject] = useState(
    task?.project_id ??
      initialProjectId ??
      snapshot.state.projects.find((p) => !p.archived)?.id ??
      "",
  );
  const [minutes, setMinutes] = useState(
    String(
      Math.ceil(
        (forecast?.remaining_seconds ?? task?.estimate_seconds ?? 3600) / 60,
      ),
    ),
  );
  const [low, setLow] = useState(
    task?.low_seconds == null ? "" : String(task.low_seconds / 60),
  );
  const [high, setHigh] = useState(
    task?.high_seconds == null ? "" : String(task.high_seconds / 60),
  );
  const [deadline, setDeadline] = useState(
    task?.deadline
      ? localInput(task.deadline, snapshot.state.meta.calendar.timezone)
      : "",
  );
  // A warning belongs to the due time the user chose, never a new estimate.
  const [warningDue, setWarningDue] = useState(
    task?.warn_if_overdue ? deadline : "",
  );
  const [priority, setPriority] = useState(task?.priority ?? "normal");
  const timezone = snapshot.state.meta.calendar.timezone;
  const targetDate = date ?? localDate(snapshot.now, timezone);
  const [scheduled, setScheduled] = useState(
    task ? task.planned_start != null : true,
  );
  const [autoStart, setAutoStart] = useState(task?.auto_start ?? true);
  const [start, setStart] = useState(() => {
    if (!task) return "";
    if (task.planned_start !== null)
      return localInput(task.planned_start, timezone);
    const minute = snapshot.state.meta.calendar.start_minute;
    const hour = String(Math.floor(minute / 60)).padStart(2, "0");
    const minutes = String(minute % 60).padStart(2, "0");
    const beginning = `${targetDate}T${hour}:${minutes}`;
    const next = localInput(
      Math.ceil(snapshot.now / 300000) * 300000,
      timezone,
    );
    return targetDate === localDate(snapshot.now, timezone) && next > beginning
      ? next
      : beginning;
  });
  const followsSuggestion = useRef(!task);
  const [suggestingStart, setSuggestingStart] = useState(!task);
  const [startNote, setStartNote] = useState("");
  const [alternative, setAlternative] = useState<string | null>(null);
  const [outsideHours, setOutsideHours] = useState<OutsideHours | null>(null);
  const [extendHours, setExtendHours] = useState(false);
  const hoursChoice =
    scheduled &&
    (task?.planned_start == null ||
      start !== localInput(task.planned_start, timezone))
      ? outsideHours
      : null;
  const [timerMode, setTimerMode] = useState<TimerMode>(
    task?.timer_mode ?? "planned",
  );
  const version = useRef(snapshot.state.meta.version);
  const [status, setStatus] = useState(task?.status ?? "open");
  const [reason, setReason] = useState("");
  const draft = useRef({ minutes, deadline, start, scheduled });
  const timingSequence = useRef(0);
  const timingJob = useRef(Promise.resolve());
  const timingProblem = useRef("");
  const [timingBusy, setTimingBusy] = useState(false);
  const [timingError, setTimingError] = useState("");
  function updateTiming(
    fields: Partial<typeof draft.current>,
    source: "effort" | "deadline" | "project" = "effort",
    projectId = project,
  ) {
    const current = { ...draft.current, ...fields };
    draft.current = current;
    setMinutes(current.minutes);
    setDeadline(current.deadline);
    setStart(current.start);
    setScheduled(current.scheduled);
    const sequence = ++timingSequence.current;
    timingProblem.current = "";
    setTimingError("");
    setTimingBusy(true);
    timingJob.current = (async () => {
      try {
        if (source === "deadline" && !completeDateTime(current.deadline))
          return;
        if (current.scheduled && !completeDateTime(current.start)) return;
        const effort = Number(current.minutes);
        if (
          source !== "deadline" &&
          (!current.minutes ||
            !Number.isInteger(effort) ||
            effort < 0 ||
            effort > 525600)
        ) {
          throw new Error(
            "Enter remaining effort between 0 and 525600 whole minutes.",
          );
        }
        const reply = await call({
          kind: "task_timing",
          project_id: projectId,
          task_id: task?.id,
          start: current.scheduled ? current.start : null,
          change:
            source === "deadline"
              ? { kind: "deadline", value: current.deadline }
              : { kind: "effort", seconds: effort * 60 },
        });
        if (sequence !== timingSequence.current) return;
        if (!reply.task_timing)
          throw new Error("Could not calculate task timing.");
        const result = reply.task_timing;
        setOutsideHours(result.outside_hours);
        if (!result.outside_hours) setExtendHours(false);
        if (source === "deadline") {
          draft.current.minutes = String(result.remaining_seconds / 60);
          setMinutes(draft.current.minutes);
        } else if (source === "effort") {
          draft.current.deadline = result.deadline;
          setDeadline(result.deadline);
        }
      } catch (error) {
        if (sequence !== timingSequence.current) return;
        timingProblem.current =
          error instanceof Error
            ? error.message
            : "Could not calculate task timing.";
        setTimingError(timingProblem.current);
      } finally {
        if (sequence === timingSequence.current) setTimingBusy(false);
      }
    })();
  }
  useEffect(() => {
    if (!scheduled || !project || !followsSuggestion.current) return;
    let ignore = false;
    setSuggestingStart(true);
    setStartNote("");
    function showSuggestion(value: string | null, extra: string | null = null) {
      if (ignore || !followsSuggestion.current) return;
      setAlternative(value && value !== extra ? extra : null);
      setExtendHours(false);
      setSuggestingStart(false);
      if (!value) setStartNote("Choose a start date and time.");
      updateTiming({ start: value ?? "" });
    }
    void call({
      kind: "suggest_task_start",
      project_id: project,
      date: targetDate,
    })
      .then((reply) =>
        showSuggestion(
          reply.output ?? reply.outside_hours_start,
          reply.outside_hours_start,
        ),
      )
      .catch(() => showSuggestion(null));
    return () => {
      ignore = true;
    };
  }, [project, scheduled, targetDate]);

  useEffect(
    () => () => {
      timingSequence.current += 1;
    },
    [],
  );

  function chooseTiming(fields: { start: string } | { deadline: string }) {
    followsSuggestion.current = false;
    setAlternative(null);
    if ("start" in fields) setExtendHours(false);
    else setWarningDue(fields.deadline);
    setSuggestingStart(false);
    setStartNote("");
    updateTiming(fields, "deadline" in fields ? "deadline" : "effort");
  }
  return (
    <Dialog
      title={
        pickingZoho
          ? "Zoho tasks"
          : task
            ? "Edit task & remaining work"
            : "Add a task"
      }
      close={close}
      cancel={pickingZoho ? () => setPickingZoho(false) : close}
      action={
        !task && (
          <button
            type="button"
            className="button"
            onClick={() => setPickingZoho(!pickingZoho)}
          >
            {pickingZoho ? "Back to task" : "From Zoho"}
          </button>
        )
      }
    >
      {pickingZoho && (
        <ZohoTaskPicker
          snapshot={snapshot}
          openLinkedTask={openLinkedTask}
          pick={(name, link) => {
            setTitle(name);
            setExternal(link);
            setSyncToZoho(false);
            setPickingZoho(false);
          }}
        />
      )}
      <Form
        className="task-form"
        hidden={pickingZoho}
        label={task ? "Save revision" : sync ? "Create & sync" : "Create task"}
        footer={
          canSync && (
            <>
              {sync && (
                <div className="task-zoho-destination">
                  {fields}
                  {images.length > 0 && (
                    <p className="hint">Images stay in Open Work.</p>
                  )}
                </div>
              )}
              <label className="checkbox">
                <input
                  type="checkbox"
                  checked={sync}
                  onChange={(event) => setSyncToZoho(event.target.checked)}
                />
                Sync to Zoho
              </label>
            </>
          )
        }
        disabled={
          (sync && !destination) ||
          timingBusy ||
          readingImages ||
          !!timingError ||
          (scheduled && (suggestingStart || !completeDateTime(start))) ||
          (!!deadline && !completeDateTime(deadline))
        }
        submit={async () => {
          if (sync && !destination) return;
          await timingJob.current;
          if (timingProblem.current) throw new Error(timingProblem.current);
          const { minutes, deadline, start, scheduled } = draft.current;
          const plannedStart = scheduled
            ? task?.planned_start != null &&
              start === localInput(task.planned_start, timezone)
              ? task.planned_start
              : await instant(start)
            : undefined;
          const extend_hours = hoursChoice && extendHours ? true : undefined;
          const scheduleChanged =
            task &&
            (scheduled !== (task.planned_start != null) ||
              (scheduled && plannedStart !== task.planned_start));
          const at = deadline
            ? task?.deadline &&
              deadline ===
                localInput(task.deadline, snapshot.state.meta.calendar.timezone)
              ? task.deadline
              : await instant(deadline)
            : null;
          const warn_if_overdue = at !== null && warningDue === deadline;
          const created = await act(
            task
              ? {
                  kind: "edit_task",
                  id: task.id,
                  title,
                  description:
                    description === task.description ? undefined : description,
                  estimate_seconds: Number(minutes) * 60,
                  low_seconds: low ? Number(low) * 60 : null,
                  high_seconds: high ? Number(high) * 60 : null,
                  deadline: at,
                  warn_if_overdue,
                  status,
                  reason,
                  timer_mode: timerMode,
                  auto_start: scheduled && autoStart,
                  priority,
                  schedule: scheduleChanged
                    ? plannedStart === undefined
                      ? { kind: "backlog" }
                      : { kind: "start", at: plannedStart, extend_hours }
                    : undefined,
                }
              : {
                  kind: "create_task",
                  external,
                  project_id: project,
                  title,
                  description: description || undefined,
                  estimate_seconds: Number(minutes) * 60,
                  deadline: at,
                  warn_if_overdue,
                  priority,
                  timer_mode: timerMode,
                  auto_start: scheduled && autoStart,
                  planned_start: plannedStart,
                  extend_hours,
                },
            task ? version.current : undefined,
            imageDraft,
          );
          if (destination && created) {
            try {
              await publish(created, destination);
              notify("Created and linked Zoho task");
            } catch (error) {
              syncFailed(created.id, {
                destination,
                message:
                  error instanceof Error
                    ? error.message
                    : "Could not sync to Zoho.",
              });
              return;
            }
          } else if (sync) {
            notify("Saved in Open Work. Choose Add to Zoho to sync this task.");
          }
          close();
        }}
      >
        {external && (
          <div className="zoho-task-source">
            <span>Zoho {external.key ?? external.task_id}</span>
            <button
              type="button"
              className="text-button"
              onClick={() => {
                setExternal(undefined);
                titleField.current?.focus();
              }}
            >
              Remove link
            </button>
          </div>
        )}
        <div className="task-name-field">
          <div className="task-name-row">
            <label htmlFor={taskNameId}>Task name</label>
            <button
              type="button"
              className="text-button"
              aria-expanded={descriptionOpen}
              aria-controls={descriptionOpen ? descriptionId : undefined}
              onClick={() => setDescriptionOpen((open) => !open)}
            >
              {descriptionOpen
                ? "Hide description"
                : description || images.length
                  ? "Edit description"
                  : "Add description"}
            </button>
          </div>
          <input
            id={taskNameId}
            ref={titleField}
            autoFocus
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="What needs to get done?"
          />
        </div>
        {descriptionOpen && (
          <div className="task-description-editor" id={descriptionId}>
            <label>
              Description
              <textarea
                rows={3}
                maxLength={10_000}
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                onPaste={(event) => {
                  const data = event.clipboardData;
                  const files = clipboardImageFiles(data);
                  if (files.length) {
                    event.preventDefault();
                    addFiles(files);
                  } else if (
                    desktopClipboard &&
                    !data.getData("text/plain") &&
                    !data.getData("text/html")
                  ) {
                    event.preventDefault();
                    void addImages(1, readDesktopClipboardImage);
                  }
                }}
              />
            </label>
            <input
              ref={imageInput}
              type="file"
              accept={taskImageAccept}
              multiple
              hidden
              onChange={(event) => {
                addFiles(Array.from(event.currentTarget.files ?? []));
                event.currentTarget.value = "";
              }}
            />
            <div className="task-description-image-actions">
              <button
                type="button"
                className="button"
                disabled={!imageControlsReady}
                onClick={() => imageInput.current?.click()}
              >
                <ImagePlus size={14} /> Add image
              </button>
              {desktopClipboard ? (
                <button
                  type="button"
                  className="button"
                  disabled={!imageControlsReady}
                  onClick={() => void addImages(1, readDesktopClipboardImage)}
                >
                  Paste image
                </button>
              ) : (
                <span className="hint">or paste into the description</span>
              )}
            </div>
            {imageError && (
              <p role="alert" className="form-error">
                {imageError}
              </p>
            )}
            {savedImages.isError && !imageDraft && (
              <p role="alert" className="form-error">
                Could not load images.{" "}
                <button
                  type="button"
                  className="text-button"
                  onClick={() => void savedImages.refetch()}
                >
                  Retry
                </button>
              </p>
            )}
            <TaskImages
              images={images}
              remove={
                readingImages
                  ? undefined
                  : (index) => {
                      setImageDraft(
                        images.filter((_, position) => index !== position),
                      );
                      setImageError("");
                    }
              }
            />
          </div>
        )}
        <label>
          Project
          <select
            aria-label="Project"
            value={project}
            onChange={(e) => {
              if (e.target.value === project) return;
              setExtendHours(false);
              setAlternative(null);
              if (scheduled && followsSuggestion.current)
                setSuggestingStart(true);
              else if (scheduled) updateTiming({}, "project", e.target.value);
              setProject(e.target.value);
            }}
            disabled={!!task}
          >
            {snapshot.state.projects
              .filter((p) => !p.archived || p.id === task?.project_id)
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
          </select>
        </label>
        <p className="hint">
          {projectHours(
            snapshot.state.projects.find((p) => p.id === project),
            snapshot,
          )}
        </p>
        <label className="checkbox">
          <input
            type="checkbox"
            checked={scheduled}
            onChange={(event) =>
              updateTiming({ scheduled: event.target.checked })
            }
          />
          Schedule automatically
        </label>
        {scheduled && (
          <>
            <DateTimeField
              title={`Start at · ${timezone}`}
              name="Start"
              required
              value={start}
              onChange={(value) => chooseTiming({ start: value })}
            />
            {startNote && <p className="hint">{startNote}</p>}
            {alternative && !suggestingStart && (
              <button
                type="button"
                className="text-button"
                onClick={() => {
                  chooseTiming({ start: alternative });
                  setExtendHours(true);
                }}
              >
                Use{" "}
                {targetDate === localDate(snapshot.now, timezone)
                  ? "today"
                  : targetDate}{" "}
                at {alternative.slice(11)} outside working hours
              </button>
            )}
            {hoursChoice && !suggestingStart && (
              <OutsideHoursNotice
                slot={hoursChoice}
                timezone={timezone}
                checked={extendHours}
                disabled={timingBusy}
                onChange={setExtendHours}
              />
            )}
          </>
        )}
        <label className="checkbox">
          <input
            type="checkbox"
            checked={scheduled && autoStart}
            disabled={!scheduled}
            onChange={(event) => setAutoStart(event.target.checked)}
          />
          Auto-start timer
        </label>
        {scheduled && autoStart && (
          <p className="hint">
            Starts while Open Work is running. Waits for the current timer.
          </p>
        )}
        <div className="form-row task-timing-row">
          <DateTimeField
            title={timerMode === "deadline" ? "Due by (required)" : "Due by"}
            name="Due"
            required={timerMode === "deadline"}
            disabled={scheduled && suggestingStart}
            value={deadline}
            onChange={(value) => chooseTiming({ deadline: value })}
          />
          <label>
            Remaining (min)
            <input
              type="number"
              aria-label="Remaining effort · minutes"
              min={task ? 0 : 1}
              max={525600}
              required
              value={minutes}
              onChange={(e) => updateTiming({ minutes: e.target.value })}
            />
          </label>
        </div>
        <label
          className="checkbox"
          title="Show a warning on scheduled tasks after the due time passes"
        >
          <input
            type="checkbox"
            checked={!!deadline && warningDue === deadline}
            disabled={timingBusy || !completeDateTime(deadline)}
            onChange={(event) =>
              setWarningDue(event.target.checked ? deadline : "")
            }
          />
          Warn if overdue
        </label>
        {timingBusy && (
          <p className="hint" role="status">
            Updating task timing…
          </p>
        )}
        {timingError && (
          <p className="form-error" role="alert">
            {timingError}
          </p>
        )}
        <label>
          Task type
          <select
            aria-label="Task type"
            value={timerMode}
            onChange={(event) => setTimerMode(event.target.value as TimerMode)}
          >
            <option value="planned">Auto-stop at planned finish</option>
            <option value="manual">Standard task · manual stop</option>
            <option value="deadline">Auto-stop at deadline</option>
          </select>
        </label>
        {task ? (
          <>
            <div className="form-row">
              <label>
                Low remaining · minutes
                <input
                  type="number"
                  min="0"
                  value={low}
                  onChange={(e) => setLow(e.target.value)}
                  placeholder="Optional"
                />
              </label>
              <label>
                High remaining · minutes
                <input
                  type="number"
                  min="0"
                  value={high}
                  onChange={(e) => setHigh(e.target.value)}
                  placeholder="Optional"
                />
              </label>
            </div>
            <p className="hint">
              Scenarios are estimates, not probabilities. Original deadline:{" "}
              {task.original_deadline
                ? new Intl.DateTimeFormat("en", {
                    timeZone: snapshot.state.meta.calendar.timezone,
                    dateStyle: "medium",
                    timeStyle: "short",
                  }).format(task.original_deadline)
                : "Not set"}
              . Current forecast:{" "}
              {forecast?.finish
                ? new Intl.DateTimeFormat("en", {
                    timeZone: snapshot.state.meta.calendar.timezone,
                    dateStyle: "medium",
                    timeStyle: "short",
                  }).format(forecast.finish)
                : "Needs review"}
              .
            </p>
            <label>
              Status
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value)}
              >
                <option value="open">Open</option>
                <option value="in_progress">In progress</option>
                <option value="blocked">Blocked</option>
                <option value="done">Completed</option>
              </select>
            </label>
            <label>
              Reason for this change
              <input
                required
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Scope changed, estimate refined…"
              />
            </label>
          </>
        ) : null}
        <label>
          Priority
          <select
            value={priority}
            onChange={(e) => setPriority(e.target.value)}
          >
            <option value="normal">Normal</option>
            <option value="high">High</option>
            <option value="low">Low</option>
          </select>
        </label>
      </Form>
    </Dialog>
  );
}
export function DeleteTaskDialog({
  task,
  snapshot,
  act,
  close,
}: {
  task: Task;
  snapshot: Snapshot;
  act: Act;
  close: () => void;
}) {
  const expected = useRef(snapshot.state.meta.version);
  return (
    <Dialog title="Delete task" close={close}>
      <Form
        label="Delete task"
        submit={async () => {
          await act(
            {
              kind: "update_task",
              id: task.id,
              deleted: true,
              reason: "Task deleted after confirmation",
            },
            expected.current,
          );
          close();
        }}
      >
        <h3>{task.title}</h3>
        <p>
          This removes the task from active lists and releases future
          reservations. Its recorded work, reports and audit history are
          retained. A running timer for this task will stop.
        </p>
      </Form>
    </Dialog>
  );
}
export function InterruptForm({
  snapshot,
  act,
  close,
}: {
  snapshot: Snapshot;
  act: Act;
  close: () => void;
}) {
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState("support");
  const [minutes, setMinutes] = useState("15");
  const [reason, setReason] = useState("");
  const [requester, setRequester] = useState("");
  const [task, setTask] = useState("");
  return (
    <Dialog title="Something came up" close={close}>
      <Form
        label="Start interruption"
        submit={async () => {
          await act({
            kind: "interrupt",
            title,
            category,
            reason,
            requester,
            estimated_seconds: Number(minutes) * 60,
            task_id: task || null,
          });
          close();
        }}
      >
        <p className="hint">
          {snapshot.active
            ? `We’ll pause “${snapshot.active.activity.title}” and keep its place.`
            : "Start recording now. You can add context later."}
        </p>
        <label>
          What needs your attention?
          <input
            autoFocus
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Help with a failing deployment…"
          />
        </label>
        <div className="form-row">
          <label>
            Kind
            <CategorySelect value={category} change={setCategory} />
          </label>
          <label>
            Expected minutes
            <input
              type="number"
              min="1"
              required
              value={minutes}
              onChange={(e) => setMinutes(e.target.value)}
            />
          </label>
        </div>
        <details>
          <summary>Add context</summary>
          <label>
            Work on this task instead
            <select value={task} onChange={(e) => setTask(e.target.value)}>
              <option value="">General activity</option>
              {snapshot.state.tasks
                .filter(
                  (t) =>
                    t.status !== "done" &&
                    t.status !== "blocked" &&
                    t.deleted_at == null,
                )
                .map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title}
                  </option>
                ))}
            </select>
          </label>
          <label>
            Reason
            <input value={reason} onChange={(e) => setReason(e.target.value)} />
          </label>
          <label>
            Requester · private, optional
            <input
              value={requester}
              onChange={(e) => setRequester(e.target.value)}
            />
          </label>
        </details>
      </Form>
    </Dialog>
  );
}
export function CategorySelect({
  value,
  change,
}: {
  value: string;
  change: (value: string) => void;
}) {
  return (
    <select value={value} onChange={(e) => change(e.target.value)}>
      {[
        ["focus", "Task work"],
        ["support", "Junior / teammate support"],
        ["hotfix", "Client hotfix"],
        ["meeting", "Meeting"],
        ["recovery", "Regaining context"],
        ["break", "Break"],
      ].map(([key, label]) => (
        <option key={key} value={key}>
          {label}
        </option>
      ))}
    </select>
  );
}
export function ManualForm({
  snapshot,
  targetTask,
  segment,
  proposed,
  expected,
  act,
  close,
}: {
  snapshot: Snapshot;
  targetTask?: Task;
  segment?: Segment;
  proposed?: TimeRange;
  expected?: number;
  act: Act;
  close: () => void;
}) {
  const tz = snapshot.state.meta.calendar.timezone;
  const version = useRef(expected ?? snapshot.state.meta.version);
  const now = Date.now();
  const lastMinute =
    Math.floor(Math.min(now, snapshot.active?.start ?? now) / 60_000) * 60_000;
  const originalEnd = useRef(
    proposed?.end ?? segment?.end ?? (targetTask ? lastMinute : now),
  );
  const originalStart = useRef(
    proposed?.start ?? segment?.start ?? originalEnd.current - 30 * 60_000,
  );
  const [title, setTitle] = useState(segment?.activity.title ?? "");
  const [category, setCategory] = useState(
    segment?.activity.category ?? "focus",
  );
  const [task, setTask] = useState(segment?.activity.task_id ?? "");
  const [start, setStart] = useState(localInput(originalStart.current, tz));
  const [end, setEnd] = useState(localInput(originalEnd.current, tz));
  const [reason, setReason] = useState("");
  const [approx, setApprox] = useState(segment?.status === "approximate");
  const [replace, setReplace] = useState(false);
  // Keep the ranges and the version being reviewed together even if a timer ticks.
  const [recordings] = useState(() => {
    if (!targetTask) return [];
    const day = localDate(snapshot.view_start, tz);
    const label = (at: number) =>
      (localDate(at, tz) === day ? "" : localDate(at, tz) + " ") +
      clock(at, tz, true);
    return taskRecordings(snapshot.state.segments, targetTask.id).map(
      (range) => ({
        ...range,
        from: localInput(range.start, tz),
        to: localInput(range.end, tz),
        label: label(range.start) + "–" + label(range.end),
        stop: label(range.end),
      }),
    );
  });
  type Recording = (typeof recordings)[number];
  const [correction, setCorrection] = useState<{
    session: Recording;
    end: string;
  } | null>(null);
  const shorter =
    completeDateTime(start) && completeDateTime(end) && start < end
      ? recordings.find((r) => r.from <= start && end < r.to)
      : undefined;
  function fixEnd(session: Recording, value = session.to) {
    setCorrection({ session, end: value });
  }
  const taskHeader = targetTask && (
    <>
      <p>
        <strong>{targetTask.title}</strong>
      </p>
      {recordings.length > 0 && (
        <div
          className="view-toggle task-log-mode"
          role="group"
          aria-label="Time entry"
        >
          <button
            type="button"
            aria-pressed={!correction}
            onClick={() => setCorrection(null)}
          >
            Add time
          </button>
          <button
            type="button"
            aria-pressed={!!correction}
            onClick={() => {
              if (!correction)
                fixEnd(shorter ?? recordings[0], shorter ? end : undefined);
            }}
          >
            Fix end time
          </button>
        </div>
      )}
    </>
  );
  if (correction && targetTask) {
    const { session, end: stop } = correction;
    const review =
      completeDateTime(stop) && stop > session.from && stop < session.to;
    return (
      <Dialog title="Log task time" close={close}>
        {taskHeader}
        <Form
          key="trim"
          label="Save correction"
          disabled={!review}
          submit={async () => {
            await act(
              {
                kind: "trim_task_time",
                task_id: targetTask.id,
                start: session.start,
                recorded_end: session.end,
                end: await instant(stop),
              },
              version.current,
            );
            close();
          }}
        >
          <label>
            Recorded session
            <select
              value={session.start}
              onChange={(event) =>
                fixEnd(recordings[event.target.selectedIndex])
              }
            >
              {recordings.map((r) => (
                <option key={r.start} value={r.start}>
                  {r.label}
                </option>
              ))}
            </select>
          </label>
          <DateTimeField
            title={`Stopped at · ${tz}`}
            name="End"
            required
            value={stop}
            onChange={(value) => fixEnd(session, value)}
          />
          <p className="hint" role="status">
            {review ? (
              <>
                Remove {stop.slice(11)}–{session.stop} from Actual and time
                spent.
              </>
            ) : (
              "Choose an earlier end within this recording."
            )}
          </p>
        </Form>
      </Dialog>
    );
  }
  return (
    <Dialog
      title={
        targetTask
          ? "Log task time"
          : segment
            ? "Correct recorded work"
            : "Add work you already did"
      }
      close={close}
    >
      {taskHeader}
      <Form
        key="record"
        label={
          shorter
            ? "Review end time"
            : targetTask
              ? "Save time"
              : segment
                ? "Save correction"
                : "Save record"
        }
        disabled={!completeDateTime(start) || !completeDateTime(end)}
        submit={async () => {
          if (shorter) {
            fixEnd(shorter, end);
            return;
          }
          const activity: Activity = {
            title: targetTask?.title ?? title,
            category,
            task_id: targetTask?.id ?? (task || null),
            project_id:
              targetTask?.project_id ?? segment?.activity.project_id ?? null,
            notes: segment?.activity.notes ?? "",
          };
          const from =
            segment && start === localInput(originalStart.current, tz)
              ? originalStart.current
              : await instant(start);
          const to =
            segment && end === localInput(originalEnd.current, tz)
              ? originalEnd.current
              : await instant(end);
          await act(
            segment
              ? {
                  kind: "correct_segment",
                  id: segment.id,
                  activity,
                  start: from,
                  end: to,
                  approximate: approx,
                  reason,
                }
              : {
                  kind: "manual",
                  activity,
                  start: from,
                  end: to,
                  approximate: approx,
                  replace_overlaps: replace,
                  reason: targetTask ? "Logged missed task time" : reason,
                },
            segment ? version.current : undefined,
          );
          close();
        }}
      >
        {segment && proposed && (
          <section className="actual-correction-review">
            <h3>Review actual time</h3>
            <p>
              Recorded: {localInput(segment.start, tz).replace("T", " ")} →{" "}
              {localInput(segment.end!, tz).replace("T", " ")} ·{" "}
              {duration((segment.end! - segment.start) / 1000)}
            </p>
            <p>
              Proposed: {start.replace("T", " ")} → {end.replace("T", " ")}
              {start === localInput(proposed.start, tz) &&
                end === localInput(proposed.end, tz) &&
                ` · ${duration((proposed.end - proposed.start) / 1000)}`}
            </p>
            <p className="hint">
              This corrects work already recorded. Totals and remaining effort
              are recalculated. The accepted plan stays separate; overlapping
              records must be resolved first.
            </p>
          </section>
        )}
        {!targetTask && (
          <label>
            Activity
            <input
              autoFocus
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </label>
        )}
        <div className="date-time-range">
          <DateTimeField
            title={`From · ${tz}`}
            name="Start"
            required
            value={start}
            onChange={setStart}
          />
          <DateTimeField
            title="To"
            name="End"
            required
            value={end}
            onChange={setEnd}
          />
        </div>
        {!targetTask && (
          <>
            <label>
              Kind
              <CategorySelect value={category} change={setCategory} />
            </label>
            <label>
              Task
              <select value={task} onChange={(e) => setTask(e.target.value)}>
                <option value="">General activity</option>
                {snapshot.state.tasks.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Reason
              <input
                required
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Forgot to start the timer…"
              />
            </label>
          </>
        )}
        {shorter ? (
          <p className="hint" role="status">
            Already recorded through {shorter.stop}. Review the earlier stop at{" "}
            {end.slice(11)}.
          </p>
        ) : (
          <>
            <label className="checkbox">
              <input
                type="checkbox"
                checked={approx}
                onChange={(e) => setApprox(e.target.checked)}
              />
              Times are approximate
            </label>
            {!segment && (
              <label className="checkbox">
                <input
                  type="checkbox"
                  checked={replace}
                  onChange={(e) => setReplace(e.target.checked)}
                />
                {targetTask
                  ? "Replace overlapping recorded time"
                  : "Split and supersede overlapping closed records"}
              </label>
            )}
            {targetTask && replace && (
              <p className="hint">
                Only the overlap moves to this task. Time before and after it
                still counts.
              </p>
            )}
          </>
        )}
        {!targetTask && (
          <p className="hint">
            The original records remain in your history. Submitted time needs
            separate reconciliation.
          </p>
        )}
      </Form>
    </Dialog>
  );
}
function timeInput(minutes: number): string {
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}
function minutesInput(value: string): number {
  const [h, m] = value.split(":").map(Number);
  return h * 60 + m;
}
export function CalendarForm({
  value,
  act,
  close,
}: {
  value: Calendar;
  act: Act;
  close?: () => void;
}) {
  const [calendar, setCalendar] = useState(value);
  const [holidays, setHolidays] = useState(value.holidays.join(", "));
  const fields = [
    ["start_minute", "Start work"],
    ["end_minute", "Finish work"],
  ] as const;
  return (
    <Form
      label="Save working hours"
      submit={async () => {
        await act({
          kind: "save_calendar",
          calendar: {
            ...calendar,
            break_start: 0,
            break_end: 0,
            holidays: holidays
              .split(",")
              .map((s) => s.trim())
              .filter(Boolean),
            accepted: true,
          },
        });
        close?.();
      }}
    >
      <p className="hint">
        These are planning windows, not a requirement to track every minute.
        Review them before applying your first plan. Add movable lunch, coffee
        and other breaks directly on the day timeline.
      </p>
      <label>
        Timezone
        <input
          required
          value={calendar.timezone}
          onChange={(e) =>
            setCalendar({ ...calendar, timezone: e.target.value })
          }
          list="timezones"
        />
        <datalist id="timezones">
          {["Asia/Kolkata", "UTC", "Europe/London", "America/New_York"].map(
            (t) => (
              <option key={t}>{t}</option>
            ),
          )}
        </datalist>
      </label>
      <div className="weekday-picker">
        {["M", "T", "W", "T", "F", "S", "S"].map((name, i) => (
          <button
            aria-label={
              [
                "Monday",
                "Tuesday",
                "Wednesday",
                "Thursday",
                "Friday",
                "Saturday",
                "Sunday",
              ][i]
            }
            type="button"
            aria-pressed={calendar.workdays.includes(i + 1)}
            key={i}
            onClick={() =>
              setCalendar({
                ...calendar,
                workdays: calendar.workdays.includes(i + 1)
                  ? calendar.workdays.filter((d) => d !== i + 1)
                  : [...calendar.workdays, i + 1],
              })
            }
          >
            {name}
          </button>
        ))}
      </div>
      <div className="form-row wrap">
        {fields.map(([key, name]) => (
          <div className="clock-field" key={key}>
            <span>{name}</span>
            <TimePicker
              label={name}
              value={timeInput(calendar[key])}
              allowEndOfDay={key === "end_minute"}
              onChange={(time) =>
                setCalendar({
                  ...calendar,
                  [key]: minutesInput(time),
                })
              }
            />
          </div>
        ))}
      </div>
      <label>
        Holidays · comma-separated dates
        <input
          value={holidays}
          onChange={(e) => setHolidays(e.target.value)}
          placeholder="2026-12-25, 2027-01-01"
        />
      </label>
    </Form>
  );
}
export function Welcome({
  profileName,
  snapshot,
  act,
  close,
}: {
  profileName?: string;
  snapshot: Snapshot;
  act: Act;
  close: () => void;
}) {
  return (
    <Dialog
      title={profileName ? `Set up ${profileName}` : "Welcome to Open Work"}
      close={close}
    >
      {!profileName && (
        <p>
          Plan the day. Keep a record of the work that happens along the way.
        </p>
      )}
      <CalendarForm
        value={{
          ...snapshot.state.meta.calendar,
          timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        }}
        act={act}
        close={close}
      />
    </Dialog>
  );
}
export function SettingsPanel({
  snapshot,
  act,
  notify,
  manageProjects,
}: {
  snapshot: Snapshot;
  act: Act;
  notify: (message: string) => void;
  manageProjects: () => void;
}) {
  const [restore, setRestore] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  return (
    <div className="settings-grid">
      <section className="panel padded">
        <h2>Your work calendar</h2>
        <CalendarForm value={snapshot.state.meta.calendar} act={act} />
        <button className="button" onClick={manageProjects}>
          Manage project working hours
        </button>
      </section>
      <section className="panel padded">
        <h2>Local data & recovery</h2>
        <p>
          Everything is saved on this device. No account or connection is
          needed.
        </p>
        <code className="path">{snapshot.data_path}</code>
        <p className="hint">
          SQLite {snapshot.sqlite_version}. Work notes and backups are not
          encrypted. Zoho credentials are excluded from backups.
        </p>
        <button
          className="button"
          onClick={() => {
            void call({ kind: "backup" })
              .then((r) => notify(`Backup saved: ${r.artifact}`))
              .catch((e: Error) => notify(e.message));
          }}
        >
          <Download size={16} />
          Create a consistent backup
        </button>
        <h3>Restore a backup</h3>
        <label>
          Backup .sqlite path
          <input
            value={restore}
            onChange={(e) => setRestore(e.target.value)}
            placeholder="/path/to/open-work-….sqlite"
          />
        </label>
        <p className="hint">
          Keep the matching manifest.json beside it. Current data is backed up
          first; restored submissions require review.
        </p>
        <label className="checkbox">
          <input
            type="checkbox"
            checked={confirmed}
            onChange={(e) => setConfirmed(e.target.checked)}
          />
          Replace this workspace with the validated backup
        </label>
        <button
          className="button"
          disabled={!confirmed || !restore}
          onClick={() => {
            void call({ kind: "restore", path: restore })
              .then(() => {
                notify(
                  "Backup restored. Review any timer gap and external submissions.",
                );
                window.location.reload();
              })
              .catch((e: Error) => notify(e.message));
          }}
        >
          Validate & restore
        </button>
      </section>
      <section className="panel padded">
        <h2>Quick capture on Hyprland</h2>
        <p>
          Add your preferred binding to open quick interruption capture in the
          running app.
        </p>
        <code className="path">
          bind = SUPER SHIFT, I, exec, /path/to/open-work --quick-interrupt
        </code>
        <p className="hint">
          Open Work does not change your compositor settings. The in-app
          Interrupt button is always available.
        </p>
      </section>
    </div>
  );
}
export function Empty({
  title,
  text,
  action,
}: {
  title: string;
  text: string;
  action?: ReactNode;
}) {
  return (
    <div className="empty">
      <span className="empty-mark">
        <Plus size={24} />
      </span>
      <h3>{title}</h3>
      <p>{text}</p>
      {action}
    </div>
  );
}
export function Metric({
  label,
  value,
  note,
  icon,
}: {
  label: string;
  value: string;
  note: string;
  icon: ReactNode;
}) {
  return (
    <section className="metric">
      <div>
        <span>{label}</span>
        <span className="metric-icon">{icon}</span>
      </div>
      <strong>{value}</strong>
      <small>{note}</small>
    </section>
  );
}
export function Badge({ children }: { children: ReactNode }) {
  return (
    <span className="badge">
      <Check size={12} />
      {children}
    </span>
  );
}
export function Effort({ seconds }: { seconds: number }) {
  return <span className="mono">{duration(seconds)}</span>;
}
export function EventForm({
  snapshot,
  event,
  act,
  close,
}: {
  snapshot: Snapshot;
  event?: CalendarEvent;
  act: Act;
  close: () => void;
}) {
  const zone = snapshot.state.meta.calendar.timezone;
  const [title, setTitle] = useState(event?.title ?? "");
  const [start, setStart] = useState(
    localInput(event?.start ?? Date.now() + 3600000, zone),
  );
  const [end, setEnd] = useState(
    localInput(event?.end ?? Date.now() + 5400000, zone),
  );
  const [reason, setReason] = useState("");
  const [archived, setArchived] = useState(event?.archived ?? false);
  return (
    <Dialog
      title={event ? "Edit fixed event" : "Reserve a fixed event"}
      close={close}
    >
      <Form
        label="Save event"
        submit={async () => {
          await act({
            kind: "save_event",
            id: event?.id ?? null,
            title,
            start: await instant(start),
            end: await instant(end),
            archived,
            reason,
          });
          close();
        }}
      >
        <label>
          Event title
          <input
            required
            autoFocus
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Client meeting, appointment…"
          />
        </label>
        <div className="date-time-range">
          <DateTimeField
            title={`Start · ${zone}`}
            name="Start"
            required
            value={start}
            onChange={setStart}
          />
          <DateTimeField
            title="End"
            name="End"
            required
            value={end}
            onChange={setEnd}
          />
        </div>
        <label>
          Reason
          <input
            required
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Confirmed with the client…"
          />
        </label>
        {event && (
          <label className="checkbox">
            <input
              type="checkbox"
              checked={archived}
              onChange={(e) => setArchived(e.target.checked)}
            />
            Cancel this reservation, keeping its history
          </label>
        )}
        <p className="hint">
          Fixed events occupy planning capacity. They do not create actual hours
          or a timesheet entry.
        </p>
      </Form>
    </Dialog>
  );
}
