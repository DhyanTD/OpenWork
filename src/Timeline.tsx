import { useRef, useState, type PointerEvent } from "react";
import {
  ArrowUpRight,
  CalendarDays,
  CheckCircle2,
  CircleDot,
  GripHorizontal,
  LockKeyhole,
  Move,
  Split,
} from "lucide-react";
import type {
  Block,
  Preview,
  Snapshot,
  Task,
  CalendarEvent,
  Segment,
} from "./contracts";
import { call, clock, duration, instant, localInput } from "./api";
import { Dialog, Form } from "./components";
import { arrangeSegments } from "./timeline-layout";
type Props = {
  snapshot: Snapshot;
  propose: (preview: Preview) => void;
  notify: (message: string) => void;
  task: (task: Task) => void;
  segment?: (segment: Segment) => void;
  selectedTaskId?: string;
  compact?: boolean;
  editEvent?: (event: CalendarEvent) => void;
  schedule?: () => void;
};
export default function Timeline({
  snapshot,
  propose,
  notify,
  task,
  compact = false,
  editEvent,
  segment: inspectSegment,
  selectedTaskId,
  schedule,
}: Props) {
  const { state, view_start: from, view_end: to } = snapshot;
  const [editor, setEditor] = useState<Block | null>(null);
  const [ghost, setGhost] = useState<{
    id: string;
    delta: number;
    mode: string;
  } | null>(null);
  const drag = useRef<{
    id: string;
    y: number;
    mode: string;
    delta: number;
  } | null>(null);
  const scale = compact ? 35 : 70;
  const height = ((to - from) / 3600000) * scale;
  const plannedBlocks = (
    state.meta.plan.length ? state.meta.plan : snapshot.forecast.blocks
  )
    .slice()
    .sort((a, b) => a.start - b.start || a.id.localeCompare(b.id));
  const blocks = plannedBlocks.filter((b) => b.start < to && b.end > from);
  const taskCount = new Set(blocks.map((b) => b.task_id)).size;
  const position = (start: number, end: number) => ({
    top: Math.max(0, ((start - from) / 3600000) * scale),
    height: Math.max(
      compact ? 16 : 31,
      ((Math.min(end, to) - Math.max(start, from)) / 3600000) * scale,
    ),
  });
  async function preview(changed: Block, split = false) {
    const preserve = state.meta.plan.filter(
      (b) => b.id !== changed.id && (b.pinned || b.manual),
    );
    changed = { ...changed, manual: true };
    const changedBlocks = split
      ? [
          {
            ...changed,
            id: crypto.randomUUID(),
            end: changed.start + (changed.end - changed.start) / 2,
          },
          {
            ...changed,
            id: crypto.randomUUID(),
            start: changed.start + (changed.end - changed.start) / 2,
          },
        ]
      : [changed];
    const reply = await call({
      kind: "preview",
      anchor: snapshot.now,
      blocks: [...preserve, ...changedBlocks],
      reason: split ? "Split planned work" : "Moved or resized planned work",
    });
    if (reply.preview) propose(reply.preview);
  }
  function begin(
    e: PointerEvent<HTMLDivElement | HTMLButtonElement>,
    block: Block,
    mode: string,
  ) {
    if (block.pinned || block.start < snapshot.now) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { id: block.id, y: e.clientY, mode, delta: 0 };
  }
  function move(e: PointerEvent<HTMLDivElement>) {
    if (!drag.current) return;
    const delta =
      Math.round(((e.clientY - drag.current.y) / scale) * 12) * 300000;
    drag.current.delta = delta;
    setGhost({ id: drag.current.id, delta, mode: drag.current.mode });
  }
  function finish(e: PointerEvent<HTMLDivElement>, block: Block) {
    e.stopPropagation();
    const gesture = drag.current;
    drag.current = null;
    setGhost(null);
    if (!gesture || !gesture.delta) return;
    const next = {
      ...block,
      start: block.start + (gesture.mode === "move" ? gesture.delta : 0),
      end: block.end + gesture.delta,
    };
    void preview(next).catch((e: Error) => notify(e.message));
  }
  const rows = Array.from(
    { length: Math.ceil((to - from) / 3600000) + 1 },
    (_, i) => from + i * 3600000,
  );
  const actualPositions = arrangeSegments(
    state.segments,
    from,
    to,
    state.meta.recovery_required ? state.meta.heartbeat : Date.now(),
    scale,
    compact ? 18 : 24,
  );
  return (
    <>
      <div className={`timeline ${compact ? "compact" : ""}`}>
        <div className="timeline-labels">
          <span>TIME</span>
          <span className="planned-heading">
            <b>
              <CalendarDays size={14} /> Planned
            </b>
            <small>
              {taskCount} {taskCount === 1 ? "task" : "tasks"} · {blocks.length}{" "}
              {blocks.length === 1 ? "block" : "blocks"}
            </small>
            <small>
              {state.meta.plan.length
                ? "Accepted schedule"
                : "Forecast schedule"}{" "}
              · draggable
            </small>
          </span>
          <span className="actual-heading">
            <b>
              <CheckCircle2 size={14} /> Actual
            </b>
            <small>
              {actualPositions.length} recorded{" "}
              {actualPositions.length === 1 ? "session" : "sessions"}
              {actualPositions.some(({ segment }) => segment.end === null)
                ? " · recording now"
                : ""}
            </small>
            <small>Time tracked · select to inspect</small>
          </span>
        </div>
        {!compact && (
          <div className="timeline-legend">
            <span>
              <i className="legend-planned" /> Planned reservation
            </span>
            <span>
              <i className="legend-actual" /> Actual time
            </span>
            <span>
              <i className="legend-original" /> Original plan
            </span>
            {blocks.some(
              (b) =>
                plannedBlocks.filter((p) => p.task_id === b.task_id).length > 1,
            ) && (
              <small>
                Parts belong to the same task; gaps allow breaks or other work.
              </small>
            )}
          </div>
        )}
        <div className="time-canvas" style={{ height }}>
          <div className="time-axis">
            {rows.map((at) => (
              <span key={at} style={{ top: ((at - from) / 3600000) * scale }}>
                {clock(at, state.meta.calendar.timezone)}
              </span>
            ))}
          </div>
          <div className="time-lane planned">
            {rows.map((at) => (
              <div
                className="hour-line"
                key={at}
                style={{ top: ((at - from) / 3600000) * scale }}
              />
            ))}
            {state.meta.baseline_blocks
              .filter((b) => b.start < to && b.end > from)
              .map((block) => (
                <div
                  key={`baseline-${block.id}`}
                  className="baseline-block"
                  style={position(block.start, block.end)}
                  title={`Original plan: ${state.tasks.find((t) => t.id === block.task_id)?.title ?? "Task"}`}
                />
              ))}
            {blocks.map((block) => {
              const item = state.tasks.find((t) => t.id === block.task_id);
              const project = state.projects.find(
                (p) => p.id === item?.project_id,
              );
              const parts = plannedBlocks.filter(
                (b) => b.task_id === block.task_id,
              );
              const part =
                parts.length > 1
                  ? `Part ${parts.findIndex((b) => b.id === block.id) + 1} of ${parts.length}`
                  : "";
              const delta = ghost?.id === block.id ? ghost.delta : 0;
              const start =
                block.start + (ghost?.mode === "resize" ? 0 : delta);
              const end = block.end + delta;
              return (
                <div
                  key={block.id}
                  role="button"
                  tabIndex={0}
                  aria-label={`${item?.title}, planned ${clock(block.start, state.meta.calendar.timezone)}${part ? `, ${part}` : ""}. Enter to edit; arrow keys move five minutes.`}
                  className={`plan-block ${position(start, end).height < 65 ? "short-block" : ""} ${selectedTaskId === block.task_id ? "selected" : ""} ${block.pinned ? "pinned" : ""} ${ghost?.id === block.id ? "dragging" : ""}`}
                  title={`Planned: ${item?.title ?? "Task"}${part ? ` · ${part} · same task` : ""} · ${clock(start, state.meta.calendar.timezone)}–${clock(end, state.meta.calendar.timezone)}`}
                  style={{
                    ...position(start, end),
                  }}
                  onPointerDown={(e) => begin(e, block, "move")}
                  onPointerMove={move}
                  onPointerUp={(e) => finish(e, block)}
                  onPointerCancel={() => {
                    drag.current = null;
                    setGhost(null);
                  }}
                  onClick={() => {
                    if (item) task(item);
                  }}
                  onDoubleClick={() => setEditor(block)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") setEditor(block);
                    if (
                      ["ArrowUp", "ArrowDown"].includes(e.key) &&
                      !block.pinned
                    ) {
                      e.preventDefault();
                      const shift = (e.key === "ArrowUp" ? -1 : 1) * 300000;
                      void preview({
                        ...block,
                        start: block.start + (e.shiftKey ? 0 : shift),
                        end: block.end + shift,
                      }).catch((e: Error) => notify(e.message));
                    }
                  }}
                >
                  <span className="block-project">
                    <span className="block-kind">
                      Plan{project ? ` · ${project.name}` : ""}
                    </span>
                    {block.pinned ? (
                      <LockKeyhole size={11} />
                    ) : (
                      <Move size={11} />
                    )}
                  </span>
                  <strong className="block-title">
                    <CalendarDays size={12} />
                    <span>{item?.title ?? "Task"}</span>
                    {part && (
                      <em className="block-part">
                        {compact
                          ? `${parts.findIndex((b) => b.id === block.id) + 1}/${parts.length}`
                          : part}
                      </em>
                    )}
                  </strong>
                  <span className="block-time">
                    {clock(start, state.meta.calendar.timezone)}–
                    {clock(end, state.meta.calendar.timezone)} ·{" "}
                    {duration((end - start) / 1000)}
                  </span>
                  {!block.pinned && (
                    <button
                      className="resize-handle"
                      aria-label={`Resize ${item?.title}`}
                      onPointerDown={(e) => begin(e, block, "resize")}
                    >
                      <GripHorizontal size={16} />
                    </button>
                  )}
                </div>
              );
            })}
            {state.events
              .filter((e) => !e.archived && e.start < to && e.end > from)
              .map((event) => (
                <button
                  key={event.id}
                  className="actual-block fixed-event"
                  style={position(event.start, event.end)}
                  onClick={() => editEvent?.(event)}
                >
                  <span className="block-project">
                    Fixed event <LockKeyhole size={11} />
                  </span>
                  <strong>{event.title}</strong>
                  <span className="block-time">
                    {clock(event.start, state.meta.calendar.timezone)}–
                    {clock(event.end, state.meta.calendar.timezone)}
                  </span>
                </button>
              ))}
            {blocks.length === 0 && state.events.length === 0 && (
              <div className="lane-empty">
                Nothing scheduled on this date.
                <br />
                <small>A due date does not reserve a work slot.</small>
                {schedule && (
                  <button className="button" onClick={schedule}>
                    Schedule selected task
                  </button>
                )}
              </div>
            )}
          </div>
          <div className="time-lane actual">
            {rows.map((at) => (
              <div
                className="hour-line"
                key={at}
                style={{ top: ((at - from) / 3600000) * scale }}
              />
            ))}
            {actualPositions.map(
              ({ segment, top, height, column, columns }) => (
                <button
                  key={segment.id}
                  className={`actual-block ${segment.activity.category} ${segment.end === null ? "recording" : ""} ${height < 55 ? "short-record" : ""}`}
                  aria-label={`${segment.activity.title}, actual ${segment.activity.category}, ${clock(segment.start, segment.timezone)}${segment.end ? ` to ${clock(segment.end, segment.timezone)}` : ", running"}, ${segment.status}`}
                  title={`Actual: ${segment.activity.title} · ${segment.activity.category} · ${segment.status} · ${clock(segment.start, segment.timezone)}${segment.end ? `–${clock(segment.end, segment.timezone)}` : " · recording now"}`}
                  style={{
                    top,
                    height,
                    left: `calc(${(column / columns) * 100}% + 3px)`,
                    right: `calc(${((columns - column - 1) / columns) * 100}% + 3px)`,
                  }}
                  onClick={() => {
                    if (inspectSegment) {
                      inspectSegment(segment);
                      return;
                    }
                    const item = state.tasks.find(
                      (t) => t.id === segment.activity.task_id,
                    );
                    if (item) task(item);
                  }}
                >
                  {height >= 55 && (
                    <span className="block-project">
                      {segment.end === null ? "Recording now" : "Recorded"} ·{" "}
                      {segment.activity.category}
                      {segment.status !== "confirmed" && ` · ${segment.status}`}
                    </span>
                  )}
                  <strong className="block-title">
                    {segment.end === null ? (
                      <CircleDot size={12} />
                    ) : (
                      <CheckCircle2 size={12} />
                    )}
                    <span>{segment.activity.title}</span>
                    {segment.end === null && (
                      <em className="recording-label">Live</em>
                    )}
                  </strong>
                  {height >= 55 && (
                    <span className="block-time">
                      {clock(segment.start, segment.timezone)} ·{" "}
                      {duration(
                        ((segment.end ?? snapshot.now) - segment.start) / 1000,
                      )}
                    </span>
                  )}
                </button>
              ),
            )}
            {state.segments.length === 0 && (
              <div className="lane-empty actual-empty">
                No work recorded yet.
                <br />
                <small>Start a task to see your day unfold.</small>
              </div>
            )}
          </div>
          {Date.now() > from && Date.now() < to && (
            <div
              className="now-line"
              style={{ top: ((Date.now() - from) / 3600000) * scale }}
            >
              <span>{clock(Date.now(), state.meta.calendar.timezone)}</span>
            </div>
          )}
        </div>
        {actualPositions.some((item) => item.columns > 1) && (
          <p className="timeline-hint">
            Short records are staggered. Select a record for its exact times.
          </p>
        )}
      </div>
      {editor && (
        <BlockEditor
          block={editor}
          snapshot={snapshot}
          close={() => setEditor(null)}
          submit={async (block, split) => {
            await preview(block, split);
            setEditor(null);
          }}
        />
      )}
    </>
  );
}
export function ScheduleTaskForm({
  snapshot,
  task,
  date,
  close,
  propose,
}: {
  snapshot: Snapshot;
  task: Task;
  date: string;
  close: () => void;
  propose: (preview: Preview, date: string) => void;
}) {
  const calendar = snapshot.state.meta.calendar;
  const existing = snapshot.state.meta.plan
    .filter((b) => b.task_id === task.id && b.manual && b.start >= snapshot.now)
    .sort((a, b) => a.start - b.start)[0];
  const startMinute = calendar.start_minute;
  const defaultStart = `${date}T${String(Math.floor(startMinute / 60)).padStart(2, "0")}:${String(startMinute % 60).padStart(2, "0")}`;
  const nextStart = localInput(
    Math.ceil(Date.now() / 300000) * 300000,
    calendar.timezone,
  );
  const [start, setStart] = useState(
    existing && localInput(existing.start, calendar.timezone).startsWith(date)
      ? localInput(existing.start, calendar.timezone)
      : defaultStart < nextStart
        ? nextStart
        : defaultStart,
  );
  const remaining =
    snapshot.forecast.forecasts.find((f) => f.task_id === task.id)
      ?.remaining_seconds ?? task.estimate_seconds;
  return (
    <Dialog title="Schedule task" close={close}>
      <Form
        label="Preview schedule"
        submit={async () => {
          const reply = await call({
            kind: "schedule_task",
            task_id: task.id,
            start: await instant(start),
          });
          if (reply.preview) propose(reply.preview, start.slice(0, 10));
        }}
      >
        <h3>{task.title}</h3>
        <p>
          Reserve {duration(remaining)} of remaining work from a specific start.
        </p>
        <label>
          Scheduled start · {calendar.timezone}
          <input
            type="datetime-local"
            required
            value={start}
            onChange={(event) => setStart(event.target.value)}
          />
        </label>
        <p className="hint">
          Breaks, fixed events and other manually scheduled work are skipped.
          This replaces this task’s future reservations; other automatic work
          may move. Review all changes before applying.
        </p>
        <p className="hint">
          A deadline is a finish-by time. Scheduling does not change your
          deadline, start a timer or record actual work.
        </p>
      </Form>
    </Dialog>
  );
}
function BlockEditor({
  block,
  snapshot,
  close,
  submit,
}: {
  block: Block;
  snapshot: Snapshot;
  close: () => void;
  submit: (block: Block, split: boolean) => Promise<void>;
}) {
  const timezone = snapshot.state.meta.calendar.timezone;
  const [start, setStart] = useState(localInput(block.start, timezone));
  const [end, setEnd] = useState(localInput(block.end, timezone));
  const [pinned, setPinned] = useState(block.pinned);
  const [split, setSplit] = useState(false);
  return (
    <Dialog title="Adjust planned time" close={close}>
      <Form
        label="Review change"
        submit={async () =>
          submit(
            {
              ...block,
              start: await instant(start),
              end: await instant(end),
              pinned,
              manual: true,
            },
            split,
          )
        }
      >
        <p className="hint">
          This edits future reservations. Recorded work and deadlines stay in
          their own history.
        </p>
        <label>
          Start · {timezone}
          <input
            type="datetime-local"
            required
            value={start}
            onChange={(e) => setStart(e.target.value)}
          />
        </label>
        <label>
          End
          <input
            type="datetime-local"
            required
            value={end}
            onChange={(e) => setEnd(e.target.value)}
          />
        </label>
        <label className="checkbox">
          <input
            type="checkbox"
            checked={pinned}
            onChange={(e) => setPinned(e.target.checked)}
          />
          Pin this reservation
        </label>
        <label className="checkbox">
          <input
            type="checkbox"
            checked={split}
            onChange={(e) => setSplit(e.target.checked)}
          />
          <Split size={14} />
          Split into two blocks
        </label>
      </Form>
    </Dialog>
  );
}
export function ScheduleReview({
  preview,
  snapshot,
  close,
  apply,
}: {
  preview: Preview;
  snapshot: Snapshot;
  close: () => void;
  apply: () => Promise<void>;
}) {
  return (
    <Dialog title="Review your revised plan" close={close} wide>
      <Form label="Apply schedule" submit={apply}>
        <p>
          Changes affect planned work only. Your original commitments stay
          visible.
        </p>
        {preview.conflicts.length > 0 && (
          <div className="form-error">
            {preview.conflicts.map((c, i) => (
              <p key={i}>{c}</p>
            ))}
          </div>
        )}
        <>
          {preview.warnings.map((w, i) => (
            <p className="hint" key={i}>
              {w}. Extra reservation is a buffer, not additional task effort.
            </p>
          ))}
        </>
        <table className="data-table">
          <thead>
            <tr>
              <th>Task</th>
              <th>Scheduled start</th>
              <th>Remaining</th>
              <th>Forecast finish</th>
              <th>Due by</th>
            </tr>
          </thead>
          <tbody>
            {preview.forecasts.map((f) => {
              const task = snapshot.state.tasks.find((t) => t.id === f.task_id);
              const blocks = preview.blocks.filter(
                (b) => b.task_id === f.task_id,
              );
              const format = new Intl.DateTimeFormat("en", {
                timeZone: snapshot.state.meta.calendar.timezone,
                month: "short",
                day: "numeric",
                hour: "2-digit",
                minute: "2-digit",
                hourCycle: "h23",
              });
              return (
                <tr key={f.task_id}>
                  <td>{task?.title}</td>
                  <td>
                    {blocks.length
                      ? format.format(Math.min(...blocks.map((b) => b.start)))
                      : "Not scheduled"}
                  </td>
                  <td>{duration(f.remaining_seconds)}</td>
                  <td>{f.finish ? format.format(f.finish) : "Needs review"}</td>
                  <td>
                    {task?.deadline ? format.format(task.deadline) : "Not set"}
                    {f.late_seconds > 0 && (
                      <p className="warning-text">
                        {duration(f.late_seconds)} past agreement
                      </p>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <p className="hint">
          <ArrowUpRight size={14} />
          {preview.blocks.length} blocks · {preview.reason}. Check conflicts
          before applying.
        </p>
      </Form>
    </Dialog>
  );
}
