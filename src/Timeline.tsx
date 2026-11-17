import { useLayoutEffect, useRef, useState, type PointerEvent } from "react";
import {
  ArrowUpRight,
  CalendarDays,
  CheckCircle2,
  Coffee,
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
  PlannedBreak,
  TimelineEdit,
} from "./contracts";
import { call, clock, duration, instant, localInput } from "./api";
import { Dialog, Form } from "./components";
import {
  arrangeSegments,
  arrangeIntervals,
  intervalGeometry,
} from "./timeline-layout";
import { BreakEditor, BreakChip, breakPresets } from "./Breaks";
import { resizeEnd } from "./timeline-gestures";
import { ActualBlock, type CorrectTime } from "./ActualBlock";
import { timerDisplay } from "./timer-display";
type Props = {
  snapshot: Snapshot;
  propose: (preview: Preview) => void;
  notify: (message: string) => void;
  task: (task: Task) => void;
  segment?: (segment: Segment) => void;
  correct: CorrectTime;
  selectedTaskId?: string;
  compact?: boolean;
  editEvent?: (event: CalendarEvent) => void;
  schedule?: () => void;
  proposal?: Preview | null;
  focusNow?: number;
  recordBreak?: (entry: PlannedBreak) => void;
};
export default function Timeline({
  snapshot,
  propose,
  notify,
  task,
  compact = false,
  editEvent,
  segment: inspectSegment,
  correct,
  selectedTaskId,
  schedule,
  proposal,
  focusNow = 0,
  recordBreak,
}: Props) {
  const { state, view_start: from, view_end: to } = snapshot;
  const nowLine = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    // Focus once when opening today's view, never on clock ticks or refreshes.
    // In Week, only today's column has a current-time marker.
    nowLine.current?.scrollIntoView({ block: "center", inline: "nearest" });
  }, [from, to, compact, focusNow]);
  const [editor, setEditor] = useState<Block | null>(null);
  const [liveSchedule, setLiveSchedule] = useState<Task | null>(null);
  const [breakEditor, setBreakEditor] = useState<{
    entry?: PlannedBreak;
    preset?: string;
  } | null>(null);
  const [ghost, setGhost] = useState<{
    id: string;
    delta: number;
    mode: string;
  } | null>(null);
  const [actualDraft, setActualDraft] = useState<Block | null>(null);
  const drag = useRef<{
    id: string;
    y: number;
    mode: string;
    delta: number;
  } | null>(null);
  const scale = compact ? 35 : 70;
  const height = ((to - from) / 3600000) * scale;
  // Deletion retains past reservations and original baselines for history.
  // Those records must not return as cards when a new snapshot is rendered.
  const deletedTaskIds = new Set(
    state.tasks.filter((t) => t.deleted_at != null).map((t) => t.id),
  );
  const acceptedBlocks = state.meta.plan.filter(
    (b) => !deletedTaskIds.has(b.task_id),
  );
  const plannedBlocks = (proposal?.blocks ?? acceptedBlocks)
    .filter((b) => !deletedTaskIds.has(b.task_id))
    .map((block) => (actualDraft?.id === block.id ? actualDraft : block))
    .sort((a, b) => a.start - b.start || a.id.localeCompare(b.id));
  const blocks = plannedBlocks.filter((b) => b.start < to && b.end > from);
  // A review must draw its tasks and breaks from the same proposed schedule.
  const plannedBreaks = proposal?.breaks ?? state.breaks;
  const taskCount = new Set(blocks.map((b) => b.task_id)).size;
  const plannedPositions = arrangeIntervals(
    blocks,
    from,
    to,
    snapshot.now,
    scale,
    compact ? 24 : 40,
  );
  const position = (start: number, end: number) =>
    intervalGeometry(start, end, from, to, scale);
  async function preview(
    changed: Block,
    split = false,
    reviseEstimate?: boolean,
  ) {
    const original = acceptedBlocks.find((block) => block.id === changed.id);
    if (!original)
      throw new Error("The planned block changed. Refresh and try again.");
    const reply = await call({
      kind: "preview_timeline",
      edit: {
        kind: "task_time",
        original,
        block: { ...changed, manual: true },
        revise_estimate:
          reviseEstimate ??
          changed.end - changed.start !== original.end - original.start,
        split,
      },
    });
    if (reply.preview) propose(reply.preview);
  }
  function begin(
    e: PointerEvent<HTMLDivElement | HTMLButtonElement>,
    block: Block,
    mode: string,
  ) {
    if (
      block.pinned ||
      (block.start <= Math.max(snapshot.now, Date.now()) && mode !== "resize")
    )
      return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { id: block.id, y: e.clientY, mode, delta: 0 };
  }
  function move(e: PointerEvent<HTMLDivElement>) {
    if (!drag.current) return;
    let delta =
      Math.round(((e.clientY - drag.current.y) / scale) * 12) * 300000;
    const block = plannedBlocks.find((b) => b.id === drag.current!.id);
    if (block && drag.current.mode === "resize")
      delta =
        resizeEnd(
          block.start,
          block.end,
          delta,
          Math.max(snapshot.now, Date.now()),
        ) - block.end;
    drag.current.delta = delta;
    setGhost({ id: drag.current.id, delta, mode: drag.current.mode });
  }
  function finish(e: PointerEvent<HTMLDivElement>, block: Block) {
    e.stopPropagation();
    const gesture = drag.current;
    drag.current = null;
    if (!gesture || !gesture.delta) {
      setGhost(null);
      return;
    }
    const next = {
      ...block,
      start: block.start + (gesture.mode === "move" ? gesture.delta : 0),
      end:
        gesture.mode === "resize"
          ? resizeEnd(
              block.start,
              block.end,
              gesture.delta,
              Math.max(snapshot.now, Date.now()),
            )
          : block.end + gesture.delta,
    };
    void preview(next)
      .catch((e: Error) => notify(e.message))
      .finally(() => setGhost(null));
  }
  const rows = Array.from(
    { length: Math.ceil((to - from) / 3600000) + 1 },
    (_, i) => from + i * 3600000,
  );
  const actualPositions = arrangeSegments(
    state.segments,
    from,
    to,
    snapshot.active
      ? timerDisplay(
          snapshot.active,
          snapshot,
          Math.max(snapshot.now, Date.now()),
        ).end
      : Date.now(),
    scale,
    compact ? 24 : 40,
  );
  return (
    <>
      <div className={`timeline ${compact ? "compact" : ""}`}>
        {!compact && (
          <div className="break-palette" aria-label="Add planned breaks">
            <span>
              <Coffee size={13} />
              Add break
            </span>
            {breakPresets.map((preset) => (
              <button
                className="break-preset"
                key={preset.type}
                onClick={() => setBreakEditor({ preset: preset.type })}
              >
                {preset.title}
                <small>{preset.minutes}m</small>
              </button>
            ))}
          </div>
        )}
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
              {proposal
                ? "Preview · apply or cancel"
                : "Accepted schedule · draggable"}
            </small>
          </span>
          <span className="break-heading">
            <b>
              <Coffee size={14} />
              Breaks
            </b>
            <small>
              {
                plannedBreaks.filter(
                  (b) => !b.archived && b.start < to && b.end > from,
                ).length
              }{" "}
              planned
            </small>
            <small>Drag · resize</small>
          </span>
          <span className="actual-heading">
            <b>
              <CheckCircle2 size={14} /> Actual
            </b>
            <small>
              {actualPositions.length} recorded{" "}
              {actualPositions.length === 1 ? "session" : "sessions"}
              {actualPositions.some(({ segment }) => segment.end === null)
                ? state.meta.recovery_required
                  ? " · paused for gap review"
                  : " · recording now"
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
                {at === to ? "24:00" : clock(at, state.meta.calendar.timezone)}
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
              .filter(
                (b) =>
                  !deletedTaskIds.has(b.task_id) &&
                  b.start < to &&
                  b.end > from,
              )
              .map((block) => (
                <div
                  key={`baseline-${block.id}`}
                  className="baseline-block"
                  style={position(block.start, block.end)}
                  title={`Original plan: ${state.tasks.find((t) => t.id === block.task_id)?.title ?? "Task"}`}
                />
              ))}
            {plannedPositions.map(({ item: block, column, columns }) => {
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
              const delta =
                !proposal && ghost?.id === block.id ? ghost.delta : 0;
              const start =
                block.start + (ghost?.mode === "resize" ? 0 : delta);
              const end = block.end + delta;
              const geometry = position(start, end);
              return (
                <div
                  key={block.id}
                  role="button"
                  tabIndex={0}
                  aria-label={`${item?.title}, planned ${clock(block.start, state.meta.calendar.timezone)}${part ? `, ${part}` : ""}. Enter to edit; arrow keys move five minutes; Shift and arrow keys resize.${proposal ? " Schedule preview; apply or cancel." : ""}`}
                  className={`plan-block ${geometry.height < 65 ? "short-block" : ""} ${geometry.height < 40 ? "condensed-interval" : ""} ${geometry.height < 18 ? "interval-callout" : ""} ${selectedTaskId === block.task_id ? "selected" : ""} ${block.pinned ? "pinned" : ""} ${ghost?.id === block.id || actualDraft?.id === block.id ? "dragging" : ""} ${proposal ? "proposal-block" : ""}`}
                  title={`${proposal ? "Preview" : "Planned"}: ${item?.title ?? "Task"}${part ? ` · ${part} · same task` : ""} · ${clock(start, state.meta.calendar.timezone)}–${clock(end, state.meta.calendar.timezone)}`}
                  style={{
                    ...geometry,
                    left: `calc(${(column / columns) * 100}% + 3px)`,
                    right: `calc(${((columns - column - 1) / columns) * 100}% + 3px)`,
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
                    if (e.key === "Enter") {
                      e.preventDefault();
                      e.stopPropagation();
                      setEditor(block);
                      return;
                    }
                    if (
                      ["ArrowUp", "ArrowDown"].includes(e.key) &&
                      !block.pinned
                    ) {
                      e.preventDefault();
                      if (
                        !e.shiftKey &&
                        block.start <= Math.max(snapshot.now, Date.now())
                      )
                        return;
                      const shift = (e.key === "ArrowUp" ? -1 : 1) * 300000;
                      void preview({
                        ...block,
                        start: block.start + (e.shiftKey ? 0 : shift),
                        end: e.shiftKey
                          ? resizeEnd(
                              block.start,
                              block.end,
                              shift,
                              Math.max(snapshot.now, Date.now()),
                            )
                          : block.end + shift,
                      }).catch((e: Error) => notify(e.message));
                    }
                  }}
                >
                  <div className="interval-details">
                    <span className="block-project">
                      <span className="block-kind">
                        {proposal ? "Preview" : "Plan"}
                        {project ? ` · ${project.name}` : ""}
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
                      {end > start && end - start < 60_000
                        ? "<1m"
                        : duration((end - start) / 1000)}
                    </span>
                  </div>
                  {!block.pinned && (
                    <button
                      className="resize-handle"
                      aria-label={`Resize ${item?.title}`}
                      title="Drag to adjust the end; cannot end before now"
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
          <div className="time-lane breaks" aria-label="Planned breaks">
            {rows.map((at) => (
              <div
                className="hour-line"
                key={at}
                style={{ top: ((at - from) / 3600000) * scale }}
              />
            ))}
            {arrangeIntervals(
              plannedBreaks.filter((b) => !b.archived),
              from,
              to,
              snapshot.now,
              scale,
              compact ? 18 : 40,
            ).map((position) => (
              <BreakChip
                key={position.item.id}
                position={position}
                snapshot={snapshot}
                scale={scale}
                compact={compact}
                edit={() => setBreakEditor({ entry: position.item })}
                propose={propose}
                notify={notify}
              />
            ))}
          </div>
          <div className="time-lane actual">
            {rows.map((at) => (
              <div
                className="hour-line"
                key={at}
                style={{ top: ((at - from) / 3600000) * scale }}
              />
            ))}
            {actualPositions.map((position) => {
              const { segment } = position;
              const item = state.tasks.find(
                (t) => t.id === segment.activity.task_id && t.status !== "done",
              );
              const related = acceptedBlocks.filter(
                (b) => b.task_id === segment.activity.task_id,
              );
              const now = Math.max(snapshot.now, Date.now());
              const plan =
                related.find((b) => b.start <= now && b.end > now) ??
                related.find((b) => b.start > now) ??
                related.at(-1);
              return (
                <ActualBlock
                  key={segment.id}
                  {...position}
                  snapshot={snapshot}
                  scale={scale}
                  compact={compact}
                  plan={plan}
                  previewPlan={setActualDraft}
                  correct={correct}
                  inspect={() => {
                    if (inspectSegment) inspectSegment(segment);
                    else if (item) task(item);
                  }}
                  editPlan={setEditor}
                  resizePlan={async (block) => {
                    if (block.pinned)
                      throw new Error(
                        "Unpin the planned reservation before adjusting its end.",
                      );
                    await preview(block);
                  }}
                  schedule={item ? () => setLiveSchedule(item) : undefined}
                  notify={notify}
                />
              );
            })}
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
              ref={nowLine}
              className="now-line"
              style={{ top: ((Date.now() - from) / 3600000) * scale }}
            >
              <span>{clock(Date.now(), state.meta.calendar.timezone)}</span>
            </div>
          )}
        </div>
        {!compact && (
          <p className="timeline-hint">
            Drag task handles to resize. In Actual, closed records open a
            correction review; a live task handle adjusts its planned end. Short
            planned spans use a time rail with a label beside it.
          </p>
        )}
        {actualPositions.some((item) => item.columns > 1) && (
          <p className="timeline-hint">
            Short records are staggered. Select a record for its exact times.
          </p>
        )}
      </div>
      {liveSchedule && (
        <ScheduleTaskForm
          snapshot={snapshot}
          task={liveSchedule}
          date={localInput(from, state.meta.calendar.timezone).slice(0, 10)}
          close={() => setLiveSchedule(null)}
          propose={(preview) => {
            setLiveSchedule(null);
            propose(preview);
          }}
        />
      )}
      {breakEditor && (
        <BreakEditor
          snapshot={snapshot}
          date={localInput(from, state.meta.calendar.timezone).slice(0, 10)}
          entry={breakEditor.entry}
          record={
            breakEditor.entry && recordBreak
              ? () => recordBreak(breakEditor.entry!)
              : undefined
          }
          preset={breakEditor.preset}
          close={() => setBreakEditor(null)}
          propose={(preview) => {
            setBreakEditor(null);
            propose(preview);
          }}
        />
      )}
      {editor && (
        <BlockEditor
          block={editor}
          snapshot={snapshot}
          close={() => setEditor(null)}
          submit={async (block, split, reviseEstimate) => {
            await preview(block, split, reviseEstimate);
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
  submit: (
    block: Block,
    split: boolean,
    reviseEstimate: boolean,
  ) => Promise<void>;
}) {
  const timezone = snapshot.state.meta.calendar.timezone;
  const [start, setStart] = useState(localInput(block.start, timezone));
  const initialMinutes = String((block.end - block.start) / 60000);
  const [minutes, setMinutes] = useState(initialMinutes);
  const [reviseEstimate, setReviseEstimate] = useState(true);
  const [pinned, setPinned] = useState(block.pinned);
  const [split, setSplit] = useState(false);
  return (
    <Dialog title="Adjust task time" close={close}>
      <Form
        label="Review change"
        submit={async () => {
          const at =
            start === localInput(block.start, timezone)
              ? block.start
              : await instant(start);
          await submit(
            {
              ...block,
              start: at,
              end:
                at +
                (minutes === initialMinutes
                  ? block.end - block.start
                  : Math.round(Number(minutes) * 60000)),
              pinned,
              manual: true,
            },
            split,
            reviseEstimate && minutes !== initialMinutes,
          );
        }}
      >
        <p className="hint">
          Adjust the reserved end, including while work is in progress. The end
          cannot be earlier than now. Recorded work and deadlines stay in their
          own history.
        </p>
        <label>
          Start · {timezone}
          <input
            type="datetime-local"
            required
            disabled={block.start <= Math.max(snapshot.now, Date.now())}
            value={start}
            onChange={(e) => setStart(e.target.value)}
          />
        </label>
        <label>
          Reserved duration · minutes
          <input
            type="number"
            min={1 / 60000}
            max="525600"
            step="any"
            required
            value={minutes}
            onChange={(event) => setMinutes(event.target.value)}
          />
        </label>
        <label className="checkbox">
          <input
            type="checkbox"
            checked={reviseEstimate}
            onChange={(event) => setReviseEstimate(event.target.checked)}
          />
          Update remaining effort to match planned work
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
  repreview,
  notify,
}: {
  preview: Preview;
  snapshot: Snapshot;
  close: () => void;
  apply: (extendDeadlines: string[]) => Promise<void>;
  repreview: (edit: TimelineEdit) => Promise<void>;
  notify: (message: string) => void;
}) {
  const [extend, setExtend] = useState<string[]>([]);
  const [keepBlockedDeadlines, setKeepBlockedDeadlines] = useState(false);
  const blocked = preview.deadline_options.filter(
    (option) => option.blocks_auto_start && !extend.includes(option.task_id),
  );
  const [updating, setUpdating] = useState(false);
  const editedTask = preview.edit?.kind === "task_time" ? preview.edit : null;
  const editedBlocks = editedTask
    ? preview.blocks.filter(
        (block) => block.task_id === editedTask.block.task_id,
      )
    : [];
  const plannedEnd = editedBlocks.length
    ? Math.max(...editedBlocks.map((block) => block.end))
    : null;
  const recheck = async (edit: TimelineEdit) => {
    setUpdating(true);
    try {
      await repreview(edit);
      setExtend([]);
      setKeepBlockedDeadlines(false);
    } catch (error) {
      notify(
        error instanceof Error ? error.message : "Could not preview the change",
      );
    } finally {
      setUpdating(false);
    }
  };
  return (
    <Dialog title="Review your revised plan" close={close} wide>
      <Form
        label="Apply schedule"
        disabled={updating || (blocked.length > 0 && !keepBlockedDeadlines)}
        submit={async () => {
          if (updating) throw new Error("Wait for the updated preview.");
          if (blocked.length > 0 && !keepBlockedDeadlines)
            throw new Error(
              "Choose whether to extend the due time or keep the deadline and skip auto-start.",
            );
          await apply(extend);
        }}
      >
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
              {w}
              {w.includes("more reserved time") &&
                ". Extra reservation is a buffer, not additional task effort."}
            </p>
          ))}
        </>
        {preview.edit?.kind === "break" && (
          <section className="break-review">
            <h3>
              {preview.edit.entry.archived
                ? "Remove planned break"
                : preview.edit.entry.title}
            </h3>
            <label>
              When work overlaps
              <select
                aria-label="Break overlap behavior"
                disabled={updating}
                value={preview.edit.entry.mode}
                onChange={(event) => {
                  if (preview.edit?.kind === "break")
                    void recheck({
                      ...preview.edit,
                      entry: {
                        ...preview.edit.entry,
                        mode: event.target.value,
                      },
                    });
                }}
              >
                <option value="after_task">Move break after the task</option>
                <option value="at_time">
                  Keep break time; move remaining work later
                </option>
              </select>
            </label>
            {preview.breaks
              .filter(
                (b) =>
                  b.id ===
                    (preview.edit?.kind === "break"
                      ? preview.edit.entry.id
                      : "") && !b.archived,
              )
              .map((entry) => (
                <p key={entry.id}>
                  {entry.title} ·{" "}
                  {clock(entry.start, snapshot.state.meta.calendar.timezone)}–
                  {clock(entry.end, snapshot.state.meta.calendar.timezone)} ·{" "}
                  {duration((entry.end - entry.start) / 1000)}
                  {entry.preferred_start !== entry.start && (
                    <small>
                      {" "}
                      · requested{" "}
                      {clock(
                        entry.preferred_start,
                        snapshot.state.meta.calendar.timezone,
                      )}
                      , moved after work
                    </small>
                  )}
                </p>
              ))}
          </section>
        )}
        {preview.edit?.kind === "task_time" && (
          <section className="break-review">
            <p>
              Requested end:{" "}
              {clock(
                preview.edit.block.end,
                snapshot.state.meta.calendar.timezone,
              )}
            </p>
            <p className="hint">
              Result: {editedBlocks.length} planned{" "}
              {editedBlocks.length === 1 ? "block" : "blocks"}.
              {editedBlocks.length > 1 &&
                (preview.edit.split
                  ? " You chose to split this task."
                  : " Separate parts keep explicit boundaries or gaps in available time.")}
            </p>
            {plannedEnd != null &&
              plannedEnd > preview.edit.block.end + 1000 &&
              !preview.edit.revise_estimate && (
                <p className="hint">
                  The unchanged remaining estimate still needs time beyond this
                  end. To shorten the task itself, also change remaining effort
                  below.
                </p>
              )}
            <label className="checkbox">
              <input
                type="checkbox"
                disabled={updating}
                checked={preview.edit.revise_estimate}
                onChange={(event) => {
                  if (preview.edit?.kind === "task_time")
                    void recheck({
                      ...preview.edit,
                      revise_estimate: event.target.checked,
                    });
                }}
              />
              Update remaining effort to match planned work
            </label>
            <p className="hint">
              Checked by default when resizing. Leave unchecked to reserve
              buffer without changing effort. Recorded work and the original
              estimate stay unchanged.
            </p>
            <p className="hint">
              Other tasks keep their reserved duration. Their forecasts can
              change without adding more planned blocks.
            </p>
          </section>
        )}
        {preview.edit && (
          <p className="hint">
            Only the end of a started block can be adjusted. It cannot be before
            now; dragging stops at the next minute. Apply before that end
            passes, or review a new change.
          </p>
        )}
        {preview.edit?.kind === "break" && (
          <p className="hint">
            Only already scheduled work is adjusted. Other unfinished and
            unscheduled tasks are not added to this plan.
          </p>
        )}
        {preview.task_changes.map((task) => (
          <p className="hint" key={task.id}>
            Remaining effort for {task.title}: {duration(task.estimate_seconds)}{" "}
            after applying.
          </p>
        ))}
        {preview.deadline_options.length > 0 && (
          <fieldset className="deadline-review">
            <legend>Extend agreed deadlines too?</legend>
            <p className="hint">
              Keep the current deadline by leaving it unchecked. Original
              commitments remain in history.
            </p>
            {blocked.length > 0 && (
              <p className="warning-text">
                Auto-start would be skipped for{" "}
                {blocked
                  .map(
                    (option) =>
                      snapshot.state.tasks.find(
                        (task) => task.id === option.task_id,
                      )?.title,
                  )
                  .join(", ")}
                : the scheduled start is at or after its auto-stop deadline.
                Extend its due time below, or explicitly keep the deadline and
                skip auto-start.
              </p>
            )}
            {preview.deadline_options.map((option) => (
              <label className="checkbox" key={option.task_id}>
                <input
                  type="checkbox"
                  checked={extend.includes(option.task_id)}
                  onChange={(event) =>
                    setExtend(
                      event.target.checked
                        ? [...extend, option.task_id]
                        : extend.filter((id) => id !== option.task_id),
                    )
                  }
                />
                Extend{" "}
                {
                  snapshot.state.tasks.find(
                    (task) => task.id === option.task_id,
                  )?.title
                }{" "}
                to{" "}
                {new Intl.DateTimeFormat("en", {
                  timeZone: snapshot.state.meta.calendar.timezone,
                  month: "short",
                  day: "numeric",
                  hour: "2-digit",
                  minute: "2-digit",
                  hourCycle: "h23",
                }).format(option.after)}
              </label>
            ))}
            {blocked.length > 0 && (
              <label className="checkbox">
                <input
                  type="checkbox"
                  checked={keepBlockedDeadlines}
                  onChange={(event) =>
                    setKeepBlockedDeadlines(event.target.checked)
                  }
                />
                Keep current deadlines; skip these auto-starts
              </label>
            )}
          </fieldset>
        )}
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
            {preview.forecasts.length === 0 && (
              <tr>
                <td colSpan={5}>
                  No scheduled tasks are affected by this change.
                </td>
              </tr>
            )}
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
