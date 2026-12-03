import { useRef, useState, type PointerEvent } from "react";
import {
  CheckCircle2,
  CircleDot,
  GripHorizontal,
  PauseCircle,
} from "lucide-react";
import type { Block, Segment, Snapshot } from "./contracts";
import { clock, sessionDuration } from "./api";
import { recordedRange, resizeEnd, type TimeRange } from "./timeline-gestures";
import { timerDisplay } from "./timer-display";
import { intervalGeometry } from "./timeline-layout";

export type CorrectTime = (
  segment: Segment,
  proposed: TimeRange,
  version: number,
) => void;

export function ActualBlock({
  segment,
  top,
  height,
  column,
  columns,
  snapshot,
  scale,
  compact,
  plan,
  previewStop,
  breakId,
  inspect,
  correct,
  editPlan,
  resizePlan,
  schedule,
  notify,
  previewPlan,
}: {
  segment: Segment;
  top: number;
  height: number;
  column: number;
  columns: number;
  snapshot: Snapshot;
  scale: number;
  compact: boolean;
  plan?: Block;
  previewStop: number | null;
  breakId?: string;
  inspect: () => void;
  correct: CorrectTime;
  editPlan: (block: Block) => void;
  resizePlan: (block: Block) => Promise<void>;
  schedule?: () => void;
  notify: (message: string) => void;
  previewPlan: (block: Block | null) => void;
}) {
  const live = segment.end === null;
  const zone = snapshot.state.meta.calendar.timezone;
  const gesture = useRef<{
    y: number;
    baseEnd: number;
    delta: number;
    mode: "move" | "resize";
  } | null>(null);
  const suppressClick = useRef(false);
  const [ghost, setGhost] = useState<TimeRange | null>(null);
  const now = () => Math.max(snapshot.now, Date.now());
  const display = timerDisplay(segment, snapshot, now());
  const original = { start: segment.start, end: display.end };
  const range = (
    delta: number,
    mode: "move" | "resize",
    baseEnd = plan?.end ?? now(),
  ) =>
    live && plan
      ? { start: plan.start, end: resizeEnd(plan.start, baseEnd, delta, now()) }
      : recordedRange(original, delta, mode, now());
  const begin = (event: PointerEvent<HTMLElement>, mode: "move" | "resize") => {
    if (event.button !== 0) return;
    event.stopPropagation();
    if (
      snapshot.state.meta.recovery_required ||
      (live && (!plan || mode === "move"))
    )
      return;
    event.currentTarget.setPointerCapture(event.pointerId);
    gesture.current = {
      y: event.clientY,
      baseEnd: plan?.end ?? now(),
      delta: 0,
      mode,
    };
    suppressClick.current = false;
  };
  const review = (changed: TimeRange) => {
    if (live && plan) {
      previewPlan({ ...plan, end: changed.end });
      void resizePlan({ ...plan, end: changed.end })
        .catch((error: Error) => notify(error.message))
        .finally(() => previewPlan(null));
    } else if (!live) correct(segment, changed, snapshot.state.meta.version);
  };
  const edit = () => {
    if (snapshot.state.meta.recovery_required) return;
    if (live) {
      if (plan) editPlan(plan);
      else schedule?.();
    } else correct(segment, original, snapshot.state.meta.version);
  };
  const correction = !live && ghost;
  const shown = correction || original;
  const stop = display.running ? (previewStop ?? display.cutoff) : null;
  const timed = stop !== null && stop > display.end;
  const { view_start: from, view_end: to } = snapshot;
  const elapsed = intervalGeometry(shown.start, shown.end, from, to, scale);
  const shownTop = correction ? elapsed.top : top;
  const shownHeight = timed
    ? intervalGeometry(shown.start, stop, from, to, scale).height
    : correction
      ? Math.max(compact ? 24 : 40, elapsed.height)
      : height;
  const shortTimerRecord =
    !live &&
    !correction &&
    segment.source === "timer" &&
    segment.activity.category === "focus" &&
    elapsed.height < shownHeight;
  const stopLabel =
    stop === null
      ? ""
      : `${stop === display.cutoff ? "stops" : "preview"} ${clock(stop, zone)}`;
  const width = {
    left: `calc(${(column / columns) * 100}% + 3px)`,
    right: `calc(${((columns - column - 1) / columns) * 100}% + 3px)`,
  };
  return (
    <>
      <div
        role="button"
        data-task-id={segment.activity.task_id ?? undefined}
        data-break-id={breakId}
        aria-haspopup={breakId ? "menu" : undefined}
        tabIndex={0}
        className={`actual-block ${segment.activity.category} ${display.running ? "recording" : live ? "paused-record" : "editable-record"} ${shownHeight < 55 ? "short-record" : ""} ${ghost && !live ? "dragging" : ""} ${shortTimerRecord ? "short-timer-record" : ""} ${timed ? `scheduled-stop ${shownHeight < 40 ? "condensed-interval" : ""} ${shownHeight < 18 ? "interval-callout" : ""}` : ""}`}
        aria-label={`${segment.activity.title}, actual ${segment.activity.category}, ${clock(segment.start, segment.timezone)} to ${clock(display.end, segment.timezone)}, ${live ? display.label : segment.status}${stopLabel ? `, ${stopLabel}` : ""}`}
        title={`Actual: ${segment.activity.title} · ${segment.activity.category} · ${segment.status} · ${clock(shown.start, zone)}–${clock(shown.end, zone)}${display.gap ? ` · ${display.label}; time after this boundary is unconfirmed` : live ? " · handle adjusts planned end" : " · drag to correct; Shift and arrows resize"}`}
        style={{ top: shownTop, height: shownHeight, ...width }}
        onPointerDown={(event) => begin(event, "move")}
        onPointerMove={(event) => {
          if (!gesture.current) return;
          const delta =
            Math.round(((event.clientY - gesture.current.y) / scale) * 12) *
            300_000;
          gesture.current.delta = delta;
          const next = range(
            delta,
            gesture.current.mode,
            gesture.current.baseEnd,
          );
          setGhost(next);
          if (live && plan) previewPlan({ ...plan, end: next.end });
        }}
        onPointerUp={(event) => {
          event.stopPropagation();
          const movement = gesture.current;
          gesture.current = null;
          setGhost(null);
          if (movement?.delta) {
            suppressClick.current = true;
            review(range(movement.delta, movement.mode, movement.baseEnd));
          } else {
            previewPlan(null);
          }
        }}
        onPointerCancel={() => {
          gesture.current = null;
          suppressClick.current = true;
          setGhost(null);
          previewPlan(null);
        }}
        onClick={() => {
          if (suppressClick.current) {
            suppressClick.current = false;
            return;
          }
          inspect();
        }}
        onDoubleClick={edit}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            edit();
          }
          if (
            !["ArrowUp", "ArrowDown"].includes(event.key) ||
            (live && (!event.shiftKey || !plan)) ||
            snapshot.state.meta.recovery_required
          )
            return;
          event.preventDefault();
          const delta = (event.key === "ArrowUp" ? -1 : 1) * 300_000;
          review(
            live && plan
              ? {
                  start: plan.start,
                  end: resizeEnd(plan.start, plan.end, delta, now()),
                }
              : range(delta, event.shiftKey ? "resize" : "move"),
          );
        }}
      >
        {shortTimerRecord && (
          <span
            className="actual-recorded-span"
            style={{ height: elapsed.height }}
            aria-hidden="true"
          />
        )}
        {timed && shownHeight > elapsed.height && (
          <span
            className="actual-remaining"
            style={{ top: elapsed.height }}
            aria-hidden="true"
          />
        )}
        <div className="interval-details">
          {shownHeight >= 55 && (
            <span className="block-project">
              {display.running ? "Recording now" : display.label} ·{" "}
              {segment.activity.category}
              {segment.status !== "confirmed" && ` · ${segment.status}`}
            </span>
          )}
          <strong className="block-title">
            {display.running ? (
              <CircleDot size={12} />
            ) : live ? (
              <PauseCircle size={12} />
            ) : (
              <CheckCircle2 size={12} />
            )}
            <span>{segment.activity.title}</span>
            {live && (
              <em
                className="recording-label"
                title={
                  display.cutoff != null
                    ? `Timer stops at ${clock(display.cutoff, zone)}`
                    : undefined
                }
              >
                {display.label}
                {stopLabel && !compact ? ` · ${stopLabel}` : ""}
              </em>
            )}
          </strong>
          {!compact && (
            <span className="block-time">
              {clock(shown.start, zone)}–{clock(shown.end, zone)} ·{" "}
              {sessionDuration(shown.end - shown.start)}
            </span>
          )}
        </div>
        <button
          className="resize-handle"
          aria-label={
            live
              ? `Adjust planned end for ${segment.activity.title}`
              : `Resize actual ${segment.activity.title}`
          }
          title={
            live
              ? "Adjust planned finish; actual time keeps recording"
              : "Drag to correct recorded duration"
          }
          disabled={
            snapshot.state.meta.recovery_required ||
            (live && !plan && !schedule)
          }
          onPointerDown={(event) => begin(event, "resize")}
          onKeyDown={(event) => {
            if (["Enter", " "].includes(event.key)) event.stopPropagation();
          }}
          onClick={(event) => {
            event.stopPropagation();
            if (suppressClick.current) {
              suppressClick.current = false;
              return;
            }
            edit();
          }}
        >
          <GripHorizontal size={13} />
        </button>
      </div>
      {live && ghost && (
        <div
          className="actual-plan-target"
          style={{
            top: ((ghost.end - snapshot.view_start) / 3_600_000) * scale,
            ...width,
          }}
        >
          <span>Planned end {clock(ghost.end, zone)}</span>
        </div>
      )}
    </>
  );
}
