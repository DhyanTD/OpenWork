import {
  useLayoutEffect,
  useRef,
  useState,
  type DragEvent,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
} from "react";
import {
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  ChevronRight,
  CirclePlay,
  GripHorizontal,
  LockKeyhole,
  Pause,
  Play,
  Split,
} from "lucide-react";
import type {
  Action,
  Block,
  Preview,
  Snapshot,
  Task,
  CalendarEvent,
  Segment,
  PlannedBreak,
  TimelineEdit,
} from "./contracts";
import { call, clock, duration, instant, localDate, localInput } from "./api";
import { remainingWork, useRemainingWork } from "./RemainingWork";
import { Dialog, Form, OutsideHoursNotice } from "./components";
import { DateTimeField } from "./TimePicker";
import {
  arrangeSegments,
  arrangeIntervals,
  intervalGeometry,
} from "./timeline-layout";
import { BreakEditor, BreakChip, BreakMenu } from "./Breaks";
import type { ContextMenuAnchor } from "./ContextMenu";
import { MoveRemainingButton, MoveRemainingForm } from "./MoveRemaining";
import { resizeEnd } from "./timeline-gestures";
import { ActualBlock, type CorrectTime } from "./ActualBlock";
import { TimelineSessions } from "./TimelineSessions";
import { timerDisplay } from "./timer-display";
import { timerLimit } from "./timer-limit";
import {
  deadlineDuration,
  needsManualResume,
  taskStartLabel,
} from "./task-time";
import { boardTaskDragType } from "./workspace";
type Props = {
  snapshot: Snapshot;
  projectId?: string;
  propose: (preview: Preview) => void;
  notify: (message: string) => void;
  task: (task: Task) => void;
  startTask: (task: Task, expected?: number) => void;
  segment?: (segment: Segment) => void;
  correct: CorrectTime;
  selectedTaskId?: string;
  compact?: boolean;
  editEvent?: (event: CalendarEvent) => void;
  schedule?: () => void;
  proposal?: Preview | null;
  focusNow?: number;
  run: (action: Action, expected?: number) => void;
  busy: boolean;
};
export default function Timeline({
  snapshot,
  projectId,
  propose,
  notify,
  task,
  startTask,
  compact = false,
  editEvent,
  segment: inspectSegment,
  correct,
  selectedTaskId,
  schedule,
  proposal,
  focusNow = 0,
  run,
  busy,
}: Props) {
  const { state, view_start: from, view_end: to } = snapshot;
  const clockTime = Date.now();
  const showNow = clockTime > from && clockTime < to;
  const nowLine = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    // Focus once when opening today's view, never on clock ticks or refreshes.
    // In Week, only today's column has a current-time marker.
    nowLine.current?.scrollIntoView({ block: "center", inline: "nearest" });
  }, [from, to, compact, focusNow]);
  const [editor, setEditor] = useState<Block | null>(null);
  const [earlierDate, setEarlierDate] = useState<number | null>(null);
  const [liveSchedule, setLiveSchedule] = useState<{
    task: Task;
    start?: number;
  } | null>(null);
  const [breakEditor, setBreakEditor] = useState<PlannedBreak | null>(null);
  const [breakMenu, setBreakMenu] = useState<
    (ContextMenuAnchor & { id: string }) | null
  >(null);
  const [remainingSource, setRemainingSource] = useState<{
    id: string;
    title: string;
    end: number;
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
  // Scope the drawn reservations and their baselines. The scheduler and timer
  // still use the entire workspace, including other projects' reservations.
  const hiddenTaskIds = new Set(
    state.tasks
      .filter(
        (t) =>
          t.deleted_at != null || (projectId && t.project_id !== projectId),
      )
      .map((t) => t.id),
  );
  const acceptedBlocks = state.meta.plan.filter(
    (b) => !hiddenTaskIds.has(b.task_id),
  );
  const plannedBlocks = (proposal?.blocks ?? acceptedBlocks)
    .filter((b) => !hiddenTaskIds.has(b.task_id))
    .map((block) => (actualDraft?.id === block.id ? actualDraft : block))
    .sort((a, b) => a.start - b.start || a.id.localeCompare(b.id));
  const blocks = plannedBlocks.filter((b) => b.start < to && b.end > from);
  const now = Math.max(snapshot.now, Date.now());
  const active = snapshot.active;
  const breakNote =
    active?.activity.category === "break" ? active.activity.notes : "";
  const breakPrefix = "Planned break ";
  const activeBreakId = breakNote.startsWith(breakPrefix)
    ? breakNote.slice(breakPrefix.length)
    : undefined;
  const menuBreak = state.breaks.find((entry) => entry.id === breakMenu?.id);
  const canMoveRemaining = (
    entry: { start: number; end: number },
    interruptedBreak = false,
  ) =>
    !proposal &&
    !state.meta.recovery_required &&
    entry.start < now &&
    (now < entry.end || interruptedBreak);
  const moveBreakRemainder = (entry: PlannedBreak) =>
    canMoveRemaining(
      entry,
      snapshot.interrupted_break_ids.includes(entry.id),
    ) && activeBreakId !== entry.id
      ? () => setRemainingSource(entry)
      : undefined;
  function openBreakMenu(event: MouseEvent | KeyboardEvent) {
    if (!(event.target instanceof Element)) return;
    const source = event.target.closest<HTMLElement>("[data-break-id]");
    const id = source?.dataset.breakId;
    if (!source || !id) return;
    event.preventDefault();
    if (busy || proposal || state.meta.recovery_required) return;
    const rect = source.getBoundingClientRect();
    const pointer = "clientX" in event && (event.clientX || event.clientY);
    setBreakMenu({
      id,
      source,
      left: pointer ? event.clientX : rect.left,
      top: pointer ? event.clientY : rect.bottom,
    });
  }
  const runningTaskId =
    active?.interruption_id === null && active.activity.category === "focus"
      ? active.activity.task_id
      : null;
  const timerBlocks = new Map<string, Block>();
  if (!proposal && from <= now && now < to) {
    for (const block of blocks) {
      if (
        active &&
        runningTaskId !== block.task_id &&
        !state.meta.paused_task_ids.includes(block.task_id)
      )
        continue;
      const current = timerBlocks.get(block.task_id);
      if (!current || current.end <= now) timerBlocks.set(block.task_id, block);
    }
  }
  const earlier = new Set(
    proposal
      ? []
      : blocks
          .filter(
            (block) =>
              block.end <= now &&
              !(
                timerBlocks.get(block.task_id)?.id === block.id &&
                (runningTaskId === block.task_id ||
                  state.meta.paused_task_ids.includes(block.task_id))
              ),
          )
          .map((block) => block.id),
  );
  const showEarlier = earlierDate === from;
  // A review must draw its tasks and breaks from the same proposed schedule.
  const plannedBreaks = (proposal?.breaks ?? state.breaks).filter(
    (entry) => !entry.archived,
  );
  const fixedEvents = state.events.filter((event) => !event.archived);
  const plannedPositions = arrangeIntervals(
    [
      ...blocks
        .filter((entry) => showEarlier || !earlier.has(entry.id))
        .map((entry) => ({ kind: "task" as const, ...entry, entry })),
      ...plannedBreaks.map((entry) => ({
        kind: "break" as const,
        ...entry,
        entry,
      })),
      ...fixedEvents.map((entry) => ({
        kind: "event" as const,
        ...entry,
        entry,
      })),
    ],
    from,
    to,
    snapshot.now,
    scale,
    // Short labels use a 24px callout. Keep adjacent full-size reservations
    // in one lane once there is enough room for that label.
    24,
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
      e.button !== 0 ||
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
  function dropTask(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    if (proposal || state.meta.recovery_required) return;
    const payload = event.dataTransfer.getData(boardTaskDragType);
    if (!payload) return;
    async function reviewDrop(start: number) {
      const { taskId, blockId } = JSON.parse(payload) as {
        taskId: string;
        blockId?: string;
      };
      const item = state.tasks.find((entry) => entry.id === taskId);
      if (
        !item ||
        item.deleted_at !== null ||
        item.status === "done" ||
        item.status === "blocked"
      )
        return;
      const earliest =
        from +
        Math.ceil((Math.max(snapshot.now, Date.now()) - from) / 300000) *
          300000;
      start = Math.max(start, earliest);
      if (start >= to) throw new Error("Choose a future time on the timeline.");
      const block = blockId
        ? acceptedBlocks.find(
            (entry) => entry.id === blockId && entry.task_id === taskId,
          )
        : undefined;
      if (blockId && (!block || block.pinned))
        throw new Error("This planned block can no longer be moved.");
      // A started card moves the remaining effort, never the elapsed block.
      if (
        block &&
        block.start > Math.max(snapshot.now, Date.now()) &&
        active?.activity.task_id !== taskId
      ) {
        if (block.start !== start)
          await preview({
            ...block,
            start,
            end: start + block.end - block.start,
          });
      } else if (remainingWork(item, snapshot) === 0) {
        setLiveSchedule({ task: item, start });
      } else {
        const reply = await call({
          kind: "schedule_task",
          task_id: taskId,
          start,
        });
        if (reply.preview) propose(reply.preview);
      }
    }
    const y = event.clientY - event.currentTarget.getBoundingClientRect().top;
    const at = from + Math.round((y / scale) * 12) * 300000;
    void reviewDrop(at).catch((error: Error) => notify(error.message));
  }

  const rows = Array.from(
    { length: Math.ceil((to - from) / 3600000) + 1 },
    (_, i) => from + i * 3600000,
  );
  const actualPositions = arrangeSegments(
    projectId
      ? state.segments.filter(
          ({ activity }) =>
            activity.project_id === projectId || activity.category === "break",
        )
      : state.segments,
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
      <div
        className={`timeline ${compact ? "compact" : ""}`}
        data-task-date={localDate(from, state.meta.calendar.timezone)}
        onContextMenu={openBreakMenu}
        onKeyDownCapture={(event) => {
          if (
            event.key === "ContextMenu" ||
            (event.shiftKey && event.key === "F10")
          )
            openBreakMenu(event);
        }}
      >
        <div className="timeline-labels">
          <span aria-hidden="true" />
          <span className="planned-heading">
            <b>
              <CalendarDays size={13} /> {proposal ? "Plan preview" : "Planned"}
            </b>
            {earlier.size > 0 && (
              <button
                type="button"
                className="earlier-plan-toggle"
                aria-label={`Earlier plan, ${earlier.size} ${earlier.size === 1 ? "block" : "blocks"}`}
                aria-pressed={showEarlier}
                title="Show or hide earlier planned blocks"
                onClick={() => setEarlierDate(showEarlier ? null : from)}
              >
                <ChevronRight size={12} aria-hidden="true" />
                <span className="earlier-plan-label">Earlier plan</span>
                <span aria-hidden="true">{earlier.size}</span>
              </button>
            )}
          </span>
          <span className="actual-heading">
            <b title="Solid fill is recorded work. Hatching shows the time until auto-stop.">
              <CheckCircle2 size={13} /> Actual
            </b>
          </span>
        </div>
        <div className="time-canvas" style={{ height }}>
          <div className="time-axis">
            {rows.map((at) => (
              <span
                key={at}
                style={{
                  top: ((at - from) / 3600000) * scale,
                  // Leave room for the current-time label near the hour.
                  visibility:
                    showNow && (Math.abs(clockTime - at) * scale) / 3600000 < 18
                      ? "hidden"
                      : undefined,
                }}
              >
                {at === to ? "24:00" : clock(at, state.meta.calendar.timezone)}
              </span>
            ))}
          </div>
          <div
            className="time-lane planned"
            aria-label="Planned reservations"
            onDragOver={(event) => {
              if (
                event.dataTransfer.types.includes(boardTaskDragType) &&
                !proposal &&
                !state.meta.recovery_required
              ) {
                event.preventDefault();
                event.dataTransfer.dropEffect = "move";
              }
            }}
            onDrop={dropTask}
          >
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
                  !hiddenTaskIds.has(b.task_id) &&
                  (showEarlier || !earlier.has(b.id)) &&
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
            {plannedPositions.map(({ item: reservation, ...placement }) => {
              const { column, columns } = placement;
              if (reservation.kind === "break") {
                const entry = reservation.entry;
                return (
                  <BreakChip
                    key={`break-${entry.id}`}
                    position={{ ...placement, item: entry }}
                    snapshot={snapshot}
                    scale={scale}
                    compact={compact}
                    edit={() => setBreakEditor(entry)}
                    moveRemaining={moveBreakRemainder(entry)}
                    propose={propose}
                    notify={notify}
                  />
                );
              }
              if (reservation.kind === "event") {
                const event = reservation.entry;
                return (
                  <button
                    key={`event-${event.id}`}
                    className="actual-block fixed-event"
                    style={{
                      ...position(event.start, event.end),
                      left: `calc(${(column / columns) * 100}% + 3px)`,
                      right: `calc(${((columns - column - 1) / columns) * 100}% + 3px)`,
                    }}
                    title={`Fixed event: ${event.title}`}
                    onClick={() => editEvent?.(event)}
                  >
                    <strong>{event.title}</strong>
                    <span className="block-time">
                      {clock(event.start, state.meta.calendar.timezone)}–
                      {clock(event.end, state.meta.calendar.timezone)}
                    </span>
                  </button>
                );
              }
              const block = reservation.entry;
              const item = state.tasks.find((t) => t.id === block.task_id);
              const parts = plannedBlocks.filter(
                (b) =>
                  b.task_id === block.task_id &&
                  (b.end > now ||
                    (b.start < to &&
                      b.end > from &&
                      (showEarlier || !earlier.has(b.id)))),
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
              const moveRemaining =
                item &&
                canMoveRemaining(block) &&
                !block.pinned &&
                active?.activity.task_id !== item.id &&
                (item.status === "open" || item.status === "in_progress") &&
                item.settled_at === null &&
                state.projects.some(
                  (project) =>
                    project.id === item.project_id && !project.archived,
                );
              const timerAction =
                item &&
                timerBlocks.get(item.id)?.id === block.id &&
                (item.status === "open" || item.status === "in_progress") &&
                item.settled_at === null &&
                state.projects.some(
                  (project) =>
                    project.id === item.project_id && !project.archived,
                );
              const pausing = item?.id === runningTaskId;
              const toggleName = pausing
                ? "Pause"
                : item
                  ? taskStartLabel(item, snapshot)
                  : "Start";
              const cutoff = item ? timerLimit(item, snapshot) : null;
              const expired = cutoff !== null && cutoff <= now;
              const manualResume =
                item && !pausing && needsManualResume(item, snapshot, now);
              const needsCutoff =
                !manualResume &&
                (expired ||
                  (item?.timer_mode === "planned" && cutoff === null));
              const toggleDisabled =
                busy ||
                state.meta.recovery_required ||
                (pausing ? expired : active !== null || needsCutoff);

              return (
                <div
                  key={block.id}
                  data-task-id={item?.id}
                  role="button"
                  tabIndex={0}
                  aria-label={`${item?.title}, planned ${clock(block.start, state.meta.calendar.timezone)}${part ? `, ${part}` : ""}. Enter to edit; arrow keys move five minutes; Shift and arrow keys resize.${proposal ? " Schedule preview; apply or cancel." : ""}`}
                  className={`plan-block ${geometry.height < 65 ? "short-block" : ""} ${geometry.height < 40 ? "condensed-interval" : ""} ${geometry.height < 18 ? "interval-callout" : ""} ${selectedTaskId === block.task_id ? "selected" : ""} ${block.pinned ? "pinned" : ""} ${ghost?.id === block.id || actualDraft?.id === block.id ? "dragging" : ""} ${proposal ? "proposal-block" : ""} ${timerAction ? "with-timer-toggle" : ""} ${moveRemaining ? "with-move-remaining" : ""} ${pausing && timerAction ? "active-plan" : ""}`}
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
                    <strong className="block-title">
                      {block.pinned && (
                        <LockKeyhole size={11} aria-label="Pinned" />
                      )}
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
                      {clock(end, state.meta.calendar.timezone)}
                      {end > start && end - start < 60_000 && " · <1m"}
                    </span>
                  </div>
                  {moveRemaining && (
                    <MoveRemainingButton
                      title={item.title}
                      open={() =>
                        setRemainingSource({ ...block, title: item.title })
                      }
                    />
                  )}
                  {timerAction && (
                    <button
                      type="button"
                      className="icon-button planned-timer-toggle"
                      aria-label={`${toggleName} ${item.title}`}
                      title={
                        !pausing && active
                          ? "Pause or stop the running activity first"
                          : !pausing && needsCutoff
                            ? `Update the ${item.timer_mode === "planned" ? "planned finish" : "deadline"} first`
                            : manualResume
                              ? "Resume with manual stop for this session"
                              : `${toggleName} task`
                      }
                      disabled={toggleDisabled}
                      onPointerDown={(event) => event.stopPropagation()}
                      onDoubleClick={(event) => event.stopPropagation()}
                      onKeyDown={(event) => event.stopPropagation()}
                      onClick={(event) => {
                        event.stopPropagation();
                        if (pausing && active) {
                          run(
                            { kind: "pause_task", segment_id: active.id },
                            state.meta.version,
                          );
                        } else {
                          startTask(item, state.meta.version);
                        }
                      }}
                    >
                      {pausing ? (
                        <Pause size={13} />
                      ) : toggleName === "Resume" ? (
                        <CirclePlay size={13} />
                      ) : (
                        <Play size={13} />
                      )}
                    </button>
                  )}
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
            {plannedPositions.length === 0 && earlier.size === 0 && (
              <div className="lane-empty">
                <p>No planned work</p>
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
            {actualPositions.map(({ item: entry, ...placement }) => {
              const { sessions, joined } = entry;
              const inspect = (segment: Segment) => {
                if (inspectSegment) inspectSegment(segment);
                else {
                  const item = state.tasks.find(
                    (t) => t.id === segment.activity.task_id,
                  );
                  if (item) task(item);
                }
              };
              if (sessions.length > 1) {
                return (
                  <TimelineSessions
                    key={sessions[0].id}
                    sessions={sessions}
                    joined={joined}
                    position={placement}
                    timezone={state.meta.calendar.timezone}
                    inspect={inspect}
                    edit={
                      state.meta.recovery_required
                        ? undefined
                        : (segment) => {
                            if (segment.end !== null)
                              correct(
                                segment,
                                { start: segment.start, end: segment.end },
                                state.meta.version,
                              );
                          }
                    }
                  />
                );
              }
              const [segment] = sessions;
              const item = state.tasks.find(
                (t) => t.id === segment.activity.task_id && t.status !== "done",
              );
              const related = acceptedBlocks.filter(
                (b) => b.task_id === segment.activity.task_id,
              );
              const now = Math.max(snapshot.now, Date.now());
              const plan =
                segment.end === null && segment.activity.manual_stop
                  ? undefined
                  : segment.end === null && item?.timer_mode === "planned"
                    ? related.at(-1)
                    : (related.find((b) => b.start <= now && b.end > now) ??
                      related.find((b) => b.start > now) ??
                      related.at(-1));
              const previewStop =
                segment.end === null &&
                !segment.activity.manual_stop &&
                item?.timer_mode === "planned" &&
                (proposal || actualDraft || ghost)
                  ? plannedBlocks.reduce<number | null>((stop, block) => {
                      if (block.task_id !== item.id) return stop;
                      const delta =
                        !proposal && ghost?.id === block.id ? ghost.delta : 0;
                      const end = block.end + delta;
                      return Math.max(stop ?? end, end);
                    }, null)
                  : null;
              return (
                <ActualBlock
                  key={segment.id}
                  {...placement}
                  segment={segment}
                  snapshot={snapshot}
                  scale={scale}
                  compact={compact}
                  plan={plan}
                  previewStop={previewStop}
                  breakId={
                    segment.id === active?.id ? activeBreakId : undefined
                  }
                  previewPlan={setActualDraft}
                  correct={correct}
                  inspect={() => inspect(segment)}
                  editPlan={setEditor}
                  resizePlan={async (block) => {
                    if (block.pinned)
                      throw new Error(
                        "Unpin the planned reservation before adjusting its end.",
                      );
                    await preview(block);
                  }}
                  schedule={
                    item ? () => setLiveSchedule({ task: item }) : undefined
                  }
                  notify={notify}
                />
              );
            })}
            {actualPositions.length === 0 && (
              <div className="lane-empty actual-empty">No recorded work</div>
            )}
          </div>
          {showNow && (
            <div
              ref={nowLine}
              className="now-line"
              style={{ top: ((clockTime - from) / 3600000) * scale }}
            >
              <span>{clock(clockTime, state.meta.calendar.timezone)}</span>
            </div>
          )}
        </div>
      </div>
      {liveSchedule && (
        <ScheduleTaskForm
          snapshot={snapshot}
          task={liveSchedule.task}
          initialStart={liveSchedule.start}
          date={localInput(from, state.meta.calendar.timezone).slice(0, 10)}
          close={() => setLiveSchedule(null)}
          propose={(preview) => {
            setLiveSchedule(null);
            propose(preview);
          }}
        />
      )}
      {breakMenu &&
        menuBreak &&
        !busy &&
        !proposal &&
        !state.meta.recovery_required && (
          <BreakMenu
            entry={menuBreak}
            snapshot={snapshot}
            running={activeBreakId === menuBreak.id}
            anchor={breakMenu}
            dismiss={() => setBreakMenu(null)}
            edit={() => setBreakEditor(menuBreak)}
            moveRemaining={moveBreakRemainder(menuBreak)}
            propose={propose}
            notify={notify}
            run={run}
          />
        )}
      {breakEditor && (
        <BreakEditor
          snapshot={snapshot}
          date={localInput(from, state.meta.calendar.timezone).slice(0, 10)}
          entry={breakEditor}
          record={() => run({ kind: "start_break", id: breakEditor.id })}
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
      {remainingSource && (
        <MoveRemainingForm
          source={remainingSource}
          timezone={state.meta.calendar.timezone}
          close={() => setRemainingSource(null)}
          propose={(preview) => {
            setRemainingSource(null);
            propose(preview);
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
  initialStart,
  close,
  propose,
}: {
  snapshot: Snapshot;
  task: Task;
  date: string;
  initialStart?: number;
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
    initialStart !== undefined
      ? localInput(initialStart, calendar.timezone)
      : existing &&
          localInput(existing.start, calendar.timezone).startsWith(date)
        ? localInput(existing.start, calendar.timezone)
        : defaultStart < nextStart
          ? nextStart
          : defaultStart,
  );
  const effort = useRemainingWork(task, snapshot);
  return (
    <Dialog title="Schedule task" close={close}>
      <Form
        label="Preview schedule"
        disabled={effort.missing}
        submit={async () => {
          const reply = await call({
            kind: "preview_timeline",
            edit: {
              kind: "task_schedule",
              task_id: task.id,
              start: await instant(start),
              exact: true,
              remaining_seconds: effort.seconds,
            },
          });
          if (reply.preview) propose(reply.preview, start.slice(0, 10));
        }}
      >
        <h3>{task.title}</h3>
        <DateTimeField
          title={`Scheduled start · ${calendar.timezone}`}
          name="Start"
          required
          value={start}
          onChange={setStart}
        />
        {effort.field}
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
        <DateTimeField
          title={`Start · ${timezone}`}
          name="Start"
          required
          disabled={block.start <= Math.max(snapshot.now, Date.now())}
          value={start}
          onChange={setStart}
        />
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
  const [updating, setUpdating] = useState(false);
  const [pendingHours, setPendingHours] = useState<boolean>();
  const [timeDraft, setTimeDraft] = useState<{ start?: string; end?: string }>(
    {},
  );
  const blocked = preview.deadline_options.filter(
    (option) => option.blocks_auto_start && !extend.includes(option.task_id),
  );
  const relevant = new Set([
    ...preview.task_changes.map((task) => task.id),
    ...preview.deadline_options.map((option) => option.task_id),
    ...(preview.edit?.kind === "task_time" ? [preview.edit.block.task_id] : []),
  ]);
  const placements = (blocks: Block[]) => {
    const byTask = new Map<string, string[]>();
    for (const block of blocks) {
      const times = byTask.get(block.task_id) ?? [];
      times.push(`${block.start}:${block.end}`);
      byTask.set(block.task_id, times);
    }
    return new Map(
      [...byTask].map(([id, times]) => [id, times.sort().join(",")]),
    );
  };
  const beforeBlocks = placements(
    snapshot.state.meta.plan.filter((block) => block.end > preview.anchor),
  );
  const afterBlocks = placements(
    preview.blocks.filter((block) => block.end > preview.anchor),
  );
  const placementChanged = (id: string) =>
    beforeBlocks.get(id) !== afterBlocks.get(id);
  const forecastChanges = preview.forecast_changes
    ? new Set(preview.forecast_changes)
    : null;
  const beforeForecasts = new Map(
    snapshot.forecast.forecasts.map((forecast) => [forecast.task_id, forecast]),
  );
  const changedForecasts = preview.forecasts.filter((forecast) => {
    const before = beforeForecasts.get(forecast.task_id);
    return (
      relevant.has(forecast.task_id) ||
      placementChanged(forecast.task_id) ||
      (forecastChanges?.has(forecast.task_id) ??
        (!before ||
          (forecast.finish === null || before.finish === null
            ? forecast.finish !== before.finish
            : Math.abs(forecast.finish - before.finish) >= 1000)))
    );
  });
  const editedTask = preview.edit?.kind === "task_time" ? preview.edit : null;
  const scheduleEdit =
    preview.edit?.kind === "task_schedule" ? preview.edit : null;
  const taskSchedule = scheduleEdit ? preview.task_changes[0] : undefined;
  const pauseOnMove =
    !!taskSchedule &&
    taskSchedule.id === snapshot.active?.activity.task_id &&
    taskSchedule.planned_start !== null;
  const editedBlocks = editedTask
    ? preview.blocks.filter(
        (block) => block.task_id === editedTask.block.task_id,
      )
    : [];
  const zone = snapshot.state.meta.calendar.timezone;
  const remainderId =
    preview.edit?.kind === "move_remaining" ? preview.edit.remainder_id : null;
  const movedRemainder = remainderId
    ? (preview.blocks.find((block) => block.id === remainderId) ??
      preview.breaks.find((entry) => entry.id === `break-${remainderId}`))
    : undefined;
  const started =
    editedTask !== null &&
    editedTask.original.start <= Math.max(snapshot.now, Date.now());
  const previewStart = editedTask
    ? localInput(editedTask.block.start, zone)
    : "";
  const previewEnd = editedTask ? localInput(editedTask.block.end, zone) : "";
  const startInput = started
    ? localInput(editedTask.original.start, zone)
    : (timeDraft.start ?? previewStart);
  const endInput = timeDraft.end ?? previewEnd;
  const timeChanged =
    startInput !== previewStart ||
    endInput !== previewEnd ||
    (started && editedTask.original.start !== editedTask.block.start);
  const format = new Intl.DateTimeFormat("en", {
    timeZone: zone,
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const shortTime = (at: number) =>
    localInput(at, zone).slice(0, 10) ===
    localInput(snapshot.view_start, zone).slice(0, 10)
      ? clock(at, zone)
      : format.format(at);
  const effort = editedTask
    ? (preview.task_changes.find((task) => task.id === editedTask.block.task_id)
        ?.estimate_seconds ??
      preview.forecasts.find((f) => f.task_id === editedTask.block.task_id)
        ?.remaining_seconds)
    : null;
  const conflictText: Record<string, string> = {
    "Planned reservations overlap": "Tasks overlap. Move one task.",
    "Planned breaks overlap": "Breaks overlap. Move one break.",
    "Review your working hours before applying a schedule":
      "Set working hours first.",
    "No working days configured": "Choose working days first.",
  };
  const conflicts = [
    ...new Set(
      preview.conflicts.map((message) => conflictText[message] ?? message),
    ),
  ];
  const recheck = async (edit: () => TimelineEdit | Promise<TimelineEdit>) => {
    setUpdating(true);
    try {
      await repreview(await edit());
      setExtend([]);
      setKeepBlockedDeadlines(false);
    } finally {
      setUpdating(false);
      setPendingHours(undefined);
    }
  };
  function recheckOption(edit: TimelineEdit) {
    void recheck(() => edit).catch((error) => {
      notify(
        error instanceof Error ? error.message : "Could not preview the change",
      );
    });
  }
  const effortChoice = editedTask && (
    <div className="review-effort">
      <label className="checkbox">
        <input
          type="checkbox"
          aria-label="Update remaining effort to match planned work"
          disabled={updating || timeChanged}
          checked={editedTask.revise_estimate}
          onChange={(event) =>
            recheckOption({
              ...editedTask,
              revise_estimate: event.target.checked,
            })
          }
        />
        Update effort
      </label>
      {effort != null && <span className="mono">{duration(effort)}</span>}
      {!editedTask.revise_estimate && <small>Extra time is buffer.</small>}
    </div>
  );
  return (
    <Dialog title="Review changes" close={close} wide>
      <Form
        className="schedule-review"
        label={
          timeChanged
            ? "Update preview"
            : pauseOnMove
              ? "Pause and move"
              : "Apply"
        }
        disabled={
          updating ||
          (!timeChanged &&
            (conflicts.length > 0 ||
              (blocked.length > 0 && !keepBlockedDeadlines)))
        }
        footer={
          <button type="button" className="button" onClick={close}>
            Cancel
          </button>
        }
        submit={async () => {
          if (updating) throw new Error("Wait for the preview.");
          if (editedTask && timeChanged) {
            await recheck(async () => {
              const [start, end] = await Promise.all([
                started
                  ? editedTask.original.start
                  : startInput === previewStart
                    ? editedTask.block.start
                    : instant(startInput),
                endInput === previewEnd
                  ? editedTask.block.end
                  : instant(endInput),
              ]);
              if (end <= start) throw new Error("End must be after start.");
              return {
                ...editedTask,
                block: { ...editedTask.block, start, end },
              };
            });
            setTimeDraft({});
            return;
          }
          if (conflicts.length > 0) return;
          if (blocked.length > 0 && !keepBlockedDeadlines)
            throw new Error("Extend due dates or skip auto-start.");
          await apply(extend);
        }}
      >
        {editedTask && (
          <div
            className="review-timing"
            role="group"
            aria-label={`Planned time in ${zone}`}
          >
            <DateTimeField
              title={started ? "Planned start (locked)" : "Planned start"}
              name="Start"
              value={startInput}
              required
              disabled={started || updating || editedTask.block.pinned}
              onChange={(start) =>
                setTimeDraft((draft) => ({ ...draft, start }))
              }
            />
            <DateTimeField
              title="Planned end"
              name="End"
              value={endInput}
              required
              disabled={updating || editedTask.block.pinned}
              onChange={(end) => setTimeDraft((draft) => ({ ...draft, end }))}
            />
          </div>
        )}
        {taskSchedule && (
          <p>
            {taskSchedule.later
              ? `Move “${taskSchedule.title}” to Later and release its remaining scheduled time.`
              : taskSchedule.planned_start === null
                ? "Move to Unscheduled"
                : `Scheduled start ${shortTime(taskSchedule.planned_start)}`}
            {scheduleEdit?.remaining_seconds != null &&
              ` · ${duration(scheduleEdit.remaining_seconds)} remaining`}
          </p>
        )}
        {pauseOnMove && (
          <p className="warning-text">
            The timer keeps running until you confirm. Recorded time stays on
            its original day.
          </p>
        )}
        {preview.outside_hours && !timeChanged && (
          <OutsideHoursNotice
            slot={preview.outside_hours}
            timezone={zone}
            checked={pendingHours ?? !!scheduleEdit?.extend_hours}
            disabled={updating}
            onChange={
              scheduleEdit && preview.offer_hours_extension
                ? (extend_hours) => {
                    setPendingHours(extend_hours);
                    recheckOption({
                      ...scheduleEdit,
                      start: preview.outside_hours?.start ?? scheduleEdit.start,
                      extend_hours,
                    });
                  }
                : undefined
            }
          />
        )}
        {movedRemainder && (
          <p>
            {duration((movedRemainder.end - movedRemainder.start) / 1000)} moved
            to {shortTime(movedRemainder.start)}–{shortTime(movedRemainder.end)}
          </p>
        )}
        {conflicts.length > 0 && (
          <div className="review-conflicts" role="alert">
            <AlertTriangle size={16} aria-hidden="true" />
            <ul>
              {conflicts.map((message) => (
                <li key={message}>{message}</li>
              ))}
            </ul>
          </div>
        )}
        {editedTask && preview.offer_hours_extension && (
          <label className="checkbox review-skip">
            <input
              type="checkbox"
              disabled={updating || timeChanged}
              checked={editedTask.extend_hours ?? false}
              onChange={(event) =>
                recheckOption({
                  ...editedTask,
                  extend_hours: event.target.checked,
                })
              }
            />
            Extend project hours for this change
          </label>
        )}
        {preview.edit?.kind === "break" && (
          <section className="review-break">
            <strong>
              {preview.edit.entry.archived
                ? "Remove planned break"
                : preview.edit.entry.title}
            </strong>
            {!preview.edit.entry.archived && (
              <>
                {preview.breaks
                  .filter(
                    (entry) =>
                      entry.id ===
                        (preview.edit?.kind === "break"
                          ? preview.edit.entry.id
                          : "") && !entry.archived,
                  )
                  .map((entry) => (
                    <span className="review-break-time" key={entry.id}>
                      {clock(entry.start, zone)}–{clock(entry.end, zone)} ·{" "}
                      {duration((entry.end - entry.start) / 1000)}
                      {entry.preferred_start !== entry.start && (
                        <small>
                          Moved from {clock(entry.preferred_start, zone)}
                        </small>
                      )}
                    </span>
                  ))}
                <label>
                  Overlap
                  <select
                    aria-label="Break overlap behavior"
                    disabled={updating}
                    value={preview.edit.entry.mode}
                    onChange={(event) => {
                      if (preview.edit?.kind === "break")
                        recheckOption({
                          ...preview.edit,
                          entry: {
                            ...preview.edit.entry,
                            mode: event.target.value,
                          },
                        });
                    }}
                  >
                    <option value="after_task">Break after task</option>
                    <option value="at_time">Task after break</option>
                  </select>
                </label>
              </>
            )}
          </section>
        )}
        {editedTask &&
          !changedForecasts.some(
            (forecast) => forecast.task_id === editedTask.block.task_id,
          ) &&
          effortChoice}
        {changedForecasts.length > 0 ? (
          <table
            className="data-table review-table"
            aria-label="Schedule changes"
          >
            <thead>
              <tr>
                <th>Task</th>
                <th title="Estimated finish">Finish</th>
                <th>Due</th>
              </tr>
            </thead>
            <tbody>
              {changedForecasts.map((forecast) => {
                const task = snapshot.state.tasks.find(
                  (task) => task.id === forecast.task_id,
                );
                const option = preview.deadline_options.find(
                  (option) => option.task_id === forecast.task_id,
                );
                const extending = extend.includes(forecast.task_id);
                return (
                  <tr key={forecast.task_id}>
                    <td>
                      {task?.title}
                      {editedTask?.block.task_id === forecast.task_id &&
                        effortChoice}
                      {forecastChanges?.has(forecast.task_id) &&
                        !placementChanged(forecast.task_id) &&
                        editedTask?.block.task_id !== forecast.task_id && (
                          <small className="hint">Forecast only</small>
                        )}
                    </td>
                    <td>
                      {forecast.finish != null
                        ? shortTime(forecast.finish)
                        : "Needs review"}
                      {!extending &&
                        task?.warn_if_overdue &&
                        afterBlocks.has(task.id) &&
                        forecast.late_seconds > 0 && (
                          <small className="warning-text">
                            Forecast {deadlineDuration(forecast.late_seconds)}{" "}
                            past due
                          </small>
                        )}
                    </td>
                    <td>
                      <span className={extending ? "review-old-due" : ""}>
                        {task?.deadline != null
                          ? shortTime(task.deadline)
                          : "Not set"}
                      </span>
                      {option && (
                        <label className="checkbox review-extend">
                          <input
                            type="checkbox"
                            disabled={updating || timeChanged}
                            checked={extending}
                            aria-label={`Extend ${task?.title ?? "task"} to ${format.format(option.after)}`}
                            onChange={(event) =>
                              setExtend(
                                event.target.checked
                                  ? [...extend, option.task_id]
                                  : extend.filter(
                                      (id) => id !== option.task_id,
                                    ),
                              )
                            }
                          />
                          Extend to {shortTime(option.after)}
                        </label>
                      )}
                      {option?.blocks_auto_start && !extending && (
                        <small className="warning-text">
                          Auto-start blocked
                        </small>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : (
          <p className="hint">No tasks affected.</p>
        )}
        {blocked.length > 0 && (
          <label className="checkbox review-skip">
            <input
              type="checkbox"
              checked={keepBlockedDeadlines}
              disabled={updating || timeChanged}
              aria-label="Keep current deadlines; skip these auto-starts"
              onChange={(event) =>
                setKeepBlockedDeadlines(event.target.checked)
              }
            />
            Keep due dates; skip auto-start
          </label>
        )}
        <details className="review-details">
          <summary>Details</summary>
          {editedTask && (
            <>
              <p>Requested end: {clock(editedTask.block.end, zone)}</p>
              <p>
                Result: {editedBlocks.length} planned{" "}
                {editedBlocks.length === 1 ? "block" : "blocks"}.
              </p>
            </>
          )}
          {editedTask &&
            preview.task_changes.map((task) => (
              <p key={task.id}>
                Remaining effort for {task.title}:{" "}
                {duration(task.estimate_seconds)}
              </p>
            ))}
          {[...new Set(preview.warnings)]
            .filter((warning) => !warning.startsWith("Auto-start for "))
            .map((warning) => (
              <p key={warning}>
                {warning}
                {warning.includes("more reserved time") &&
                  ". Extra reservation is a buffer."}
              </p>
            ))}
          <p className="hint">{preview.reason}</p>
          {preview.forecasts.length > 0 && (
            <table className="data-table" aria-label="Full schedule">
              <thead>
                <tr>
                  <th>Task</th>
                  <th>Start</th>
                  <th>Effort left</th>
                  <th>Finish</th>
                </tr>
              </thead>
              <tbody>
                {preview.forecasts.map((forecast) => {
                  const task = snapshot.state.tasks.find(
                    (task) => task.id === forecast.task_id,
                  );
                  const blocks = preview.blocks.filter(
                    (block) => block.task_id === forecast.task_id,
                  );
                  return (
                    <tr key={forecast.task_id}>
                      <td>{task?.title}</td>
                      <td>
                        {blocks.length
                          ? format.format(
                              Math.min(...blocks.map((block) => block.start)),
                            )
                          : "Not scheduled"}
                      </td>
                      <td>{duration(forecast.remaining_seconds)}</td>
                      <td>
                        {forecast.finish != null
                          ? format.format(forecast.finish)
                          : "Needs review"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </details>
      </Form>
    </Dialog>
  );
}
