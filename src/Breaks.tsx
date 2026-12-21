import { useRef, useState, type PointerEvent } from "react";
import { Coffee, GripHorizontal, Utensils, X } from "lucide-react";
import type { Action, PlannedBreak, Preview, Snapshot } from "./contracts";
import { ContextMenu, type ContextMenuAnchor } from "./ContextMenu";
import { call, clock, duration, instant, localInput } from "./api";
import { Dialog, Form } from "./components";
import { DateTimeField } from "./TimePicker";
import { intervalGeometry, type IntervalPosition } from "./timeline-layout";
import { resizeEnd } from "./timeline-gestures";
import { MoveRemainingButton } from "./MoveRemaining";

export const breakPresets = [
  { type: "coffee", title: "Coffee", minutes: 20, time: "11:30" },
  { type: "lunch", title: "Lunch", minutes: 40, time: "13:00" },
  { type: "short", title: "Short break", minutes: 10, time: "16:00" },
  { type: "custom", title: "Custom break", minutes: 15, time: "11:30" },
];
export function BreakEditor({
  snapshot,
  date,
  entry,
  preset = "coffee",
  close,
  propose,
  record,
}: {
  record?: () => void;
  snapshot: Snapshot;
  date: string;
  entry?: PlannedBreak;
  preset?: string;
  close: () => void;
  propose: (preview: Preview) => void;
}) {
  const zone = snapshot.state.meta.calendar.timezone;
  const paused =
    entry && snapshot.state.meta.paused_break_ids.includes(entry.id);
  const initial =
    breakPresets.find((p) => p.type === (entry?.break_type ?? preset)) ??
    breakPresets[0];
  const next = localInput(Math.ceil(Date.now() / 300000) * 300000, zone);
  const started = !!entry && entry.start <= Math.max(snapshot.now, Date.now());
  const wanted = entry
    ? localInput(started ? entry.start : entry.preferred_start, zone)
    : `${date}T${initial.time}`;
  const [type, setType] = useState(initial.type);
  const [title, setTitle] = useState(entry?.title ?? initial.title);
  const [start, setStart] = useState(
    entry ? wanted : wanted < next ? next : wanted,
  );
  const [minutes, setMinutes] = useState(
    String(entry ? (entry.end - entry.start) / 60000 : initial.minutes),
  );
  const [mode, setMode] = useState(entry?.mode ?? "after_task");
  const id = useRef(entry?.id ?? `break-${crypto.randomUUID()}`);
  const cancelled = useRef(false);
  const removing = useRef(false);
  const cancel = () => {
    cancelled.current = true;
    close();
  };
  async function review(archived = false) {
    const unchanged = !!entry && start === wanted;
    const at =
      entry && (archived || started)
        ? entry.start
        : unchanged
          ? entry!.preferred_start
          : await instant(start);
    const changed: PlannedBreak = {
      id: id.current,
      title,
      break_type: type,
      preferred_start:
        entry && (archived || started || unchanged)
          ? entry.preferred_start
          : at,
      start: at,
      end: at + Math.round(Number(minutes) * 60000),
      mode,
      archived,
    };
    const reply = await call({
      kind: "preview_timeline",
      edit: { kind: "break", entry: changed },
    });
    if (reply.preview && !cancelled.current) propose(reply.preview);
  }
  return (
    <Dialog title={entry ? "Edit planned break" : "Add a break"} close={cancel}>
      <Form
        label="Preview break"
        submit={() => {
          const archive = removing.current;
          removing.current = false;
          return review(archive);
        }}
        footer={
          entry && (
            <>
              {record && (
                <button
                  className="button"
                  type="button"
                  disabled={
                    snapshot.state.meta.recovery_required ||
                    snapshot.active?.activity.category === "break"
                  }
                  onClick={() => {
                    cancel();
                    record();
                  }}
                >
                  {paused ? "Resume" : "Start"} {entry.title} now
                </button>
              )}
              <button
                className="button"
                type="submit"
                onClick={() => {
                  removing.current = true;
                }}
              >
                <X size={13} />
                Remove break
              </button>
            </>
          )
        }
      >
        <div className="form-row">
          <label>
            Break type
            <select
              value={type}
              onChange={(event) => {
                const preset = breakPresets.find(
                  (p) => p.type === event.target.value,
                )!;
                setType(preset.type);
                setTitle(preset.title);
                setMinutes(String(preset.minutes));
              }}
            >
              {breakPresets.map((p) => (
                <option value={p.type} key={p.type}>
                  {p.title}
                </option>
              ))}
            </select>
          </label>
          <label>
            Duration · minutes
            <input
              type="number"
              min="1"
              max="480"
              step="any"
              required
              value={minutes}
              onChange={(event) => setMinutes(event.target.value)}
            />
          </label>
        </div>
        <label>
          Break label
          <input
            required
            value={title}
            onChange={(event) => setTitle(event.target.value)}
          />
        </label>
        <DateTimeField
          title={`${started ? "Started" : "Preferred start"} · ${zone}`}
          name="Start"
          required
          disabled={started}
          value={start}
          onChange={setStart}
        />
        <fieldset className="break-overlap-choice">
          <legend>If it overlaps work</legend>
          <label className="checkbox">
            <input
              type="radio"
              name="break-mode"
              value="after_task"
              checked={mode === "after_task"}
              onChange={() => setMode("after_task")}
            />
            Move break after the task
          </label>
          <label className="checkbox">
            <input
              type="radio"
              name="break-mode"
              value="at_time"
              checked={mode === "at_time"}
              onChange={() => setMode("at_time")}
            />
            Keep break time; move remaining work later
          </label>
        </fieldset>
        <p className="hint">
          To record a break, open it on the timeline and choose Start.
        </p>
      </Form>
    </Dialog>
  );
}
export function BreakMenu({
  entry,
  snapshot,
  running,
  anchor,
  dismiss,
  edit,
  moveRemaining,
  propose,
  notify,
  run,
}: {
  entry: PlannedBreak;
  snapshot: Snapshot;
  running: boolean;
  anchor: ContextMenuAnchor;
  dismiss: () => void;
  edit: () => void;
  moveRemaining?: () => void;
  propose: (preview: Preview) => void;
  notify: (message: string) => void;
  run: (action: Action, expected?: number) => void;
}) {
  const paused = snapshot.state.meta.paused_break_ids.includes(entry.id);
  const now = () => Math.max(snapshot.now, Date.now());
  const firstEnd = () => resizeEnd(entry.start, entry.start, 0, now());
  const canShorten = entry.start <= now() && firstEnd() < entry.end;
  async function review(changed: PlannedBreak) {
    try {
      const { preview } = await call({
        kind: "preview_timeline",
        edit: { kind: "break", entry: changed },
      });
      if (preview) propose(preview);
    } catch (error) {
      notify(
        error instanceof Error ? error.message : "Could not change the break.",
      );
    }
  }
  const timer = (action: Action) => run(action, snapshot.state.meta.version);
  return (
    <ContextMenu
      anchor={anchor}
      label={`Break actions for ${entry.title}`}
      dismiss={dismiss}
    >
      {!running && !entry.archived && (
        <button
          role="menuitem"
          disabled={snapshot.active?.activity.category === "break"}
          onClick={() => timer({ kind: "start_break", id: entry.id })}
        >
          {paused ? "Resume break" : "Start break"}
        </button>
      )}
      {running && !entry.archived && (
        <button
          role="menuitem"
          onClick={() => timer({ kind: "pause_break", id: entry.id })}
        >
          Pause break
        </button>
      )}
      {(running || paused) && (
        <button
          role="menuitem"
          onClick={() =>
            timer(
              running
                ? { kind: "stop" }
                : { kind: "end_paused_break", id: entry.id },
            )
          }
        >
          Finish break
        </button>
      )}
      {running && snapshot.state.meta.resume_stack.length > 0 && (
        <button
          role="menuitem"
          onClick={() =>
            timer({ kind: "finish", resume: true, recovery: false })
          }
        >
          Finish break & resume previous
        </button>
      )}
      {!entry.archived && (
        <>
          <div role="separator" />
          {canShorten && (
            <button
              role="menuitem"
              onClick={() => {
                const end = firstEnd();
                if (end < entry.end) void review({ ...entry, end });
              }}
            >
              {running || paused ? "Shorten planned break…" : "Finish break…"}
            </button>
          )}
          <button role="menuitem" onClick={edit}>
            Edit break…
          </button>
          {moveRemaining && (
            <button role="menuitem" onClick={moveRemaining}>
              Move remaining time…
            </button>
          )}
          <button
            role="menuitem"
            className="danger-text"
            onClick={() => {
              void review({ ...entry, archived: true });
            }}
          >
            Remove planned break…
          </button>
        </>
      )}
    </ContextMenu>
  );
}

export function BreakChip({
  position,
  snapshot,
  scale,
  compact,
  edit,
  moveRemaining,
  propose,
  notify,
}: {
  position: IntervalPosition<PlannedBreak>;
  snapshot: Snapshot;
  scale: number;
  compact: boolean;
  edit: () => void;
  moveRemaining?: () => void;
  propose: (preview: Preview) => void;
  notify: (message: string) => void;
}) {
  const { item: entry, column, columns } = position;
  const paused = snapshot.state.meta.paused_break_ids.includes(entry.id);
  const drag = useRef<{
    y: number;
    mode: "move" | "resize";
    delta: number;
  } | null>(null);
  const [ghost, setGhost] = useState<{
    mode: "move" | "resize";
    delta: number;
  } | null>(null);
  const shownStart = entry.start + (ghost?.mode === "move" ? ghost.delta : 0);
  const shownEnd = entry.end + (ghost?.delta ?? 0);
  const geometry = intervalGeometry(
    shownStart,
    shownEnd,
    snapshot.view_start,
    snapshot.view_end,
    scale,
  );
  async function review(delta: number, mode: "move" | "resize") {
    const now = Math.max(snapshot.now, Date.now());
    if (mode === "move" && entry.start <= now) return;
    const start = entry.start + (mode === "move" ? delta : 0);
    const end =
      mode === "resize"
        ? resizeEnd(start, entry.end, delta, now)
        : entry.end + delta;
    if (end <= start) {
      notify("A break needs a positive duration.");
      return;
    }
    const reply = await call({
      kind: "preview_timeline",
      edit: {
        kind: "break",
        entry: {
          ...entry,
          preferred_start: mode === "move" ? start : entry.preferred_start,
          start,
          end,
        },
      },
    });
    if (reply.preview) propose(reply.preview);
  }
  function begin(event: PointerEvent<HTMLElement>, mode: "move" | "resize") {
    if (event.button !== 0) return;
    event.stopPropagation();
    if (mode === "move" && entry.start <= Math.max(snapshot.now, Date.now()))
      return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { y: event.clientY, mode, delta: 0 };
  }
  const Icon = entry.break_type === "lunch" ? Utensils : Coffee;
  return (
    <div
      role="button"
      tabIndex={0}
      data-break-id={entry.id}
      aria-haspopup="menu"
      aria-label={`${entry.title} break, planned ${clock(entry.start, snapshot.state.meta.calendar.timezone)}, ${duration((entry.end - entry.start) / 1000)}. Enter to edit; arrow keys move five minutes; Shift and arrow keys resize.`}
      title={`${entry.title} · ${clock(shownStart, snapshot.state.meta.calendar.timezone)}–${clock(shownEnd, snapshot.state.meta.calendar.timezone)} · ${duration((shownEnd - shownStart) / 1000)}${entry.start !== entry.preferred_start ? " · moved after work" : ""}`}
      className={`break-chip ${entry.break_type} ${geometry.height < 40 ? "condensed-interval" : ""} ${geometry.height < 18 ? "interval-callout" : ""} ${ghost ? "dragging" : ""} ${moveRemaining ? "with-move-remaining" : ""}`}
      style={{
        ...geometry,
        left: `calc(${(column / columns) * 100}% + 2px)`,
        right: `calc(${((columns - column - 1) / columns) * 100}% + 2px)`,
      }}
      onPointerDown={(event) => begin(event, "move")}
      onPointerMove={(event) => {
        if (!drag.current) return;
        let delta =
          Math.round(((event.clientY - drag.current.y) / scale) * 12) * 300000;
        if (drag.current.mode === "resize")
          delta =
            resizeEnd(
              entry.start,
              entry.end,
              delta,
              Math.max(snapshot.now, Date.now()),
            ) - entry.end;
        drag.current.delta = delta;
        setGhost({ mode: drag.current.mode, delta });
      }}
      onPointerCancel={() => {
        drag.current = null;
        setGhost(null);
      }}
      onPointerUp={() => {
        const movement = drag.current;
        drag.current = null;
        setGhost(null);
        if (movement?.delta)
          void review(movement.delta, movement.mode).catch((error: Error) =>
            notify(error.message),
          );
      }}
      onDoubleClick={edit}
      onKeyDown={(event) => {
        if (event.key === "Enter") edit();
        if (["ArrowUp", "ArrowDown"].includes(event.key)) {
          event.preventDefault();
          void review(
            (event.key === "ArrowUp" ? -1 : 1) * 300000,
            event.shiftKey ? "resize" : "move",
          ).catch((error: Error) => notify(error.message));
        }
      }}
    >
      <div className="interval-details">
        <strong>
          <Icon size={12} />
          <span>{entry.title}</span>
        </strong>
        <small>
          {duration((shownEnd - shownStart) / 1000)}
          {paused && " · Paused"}
          {!compact &&
            ` · ${clock(shownStart, snapshot.state.meta.calendar.timezone)}–${clock(shownEnd, snapshot.state.meta.calendar.timezone)}`}
        </small>
      </div>
      {moveRemaining && (
        <MoveRemainingButton title={entry.title} open={moveRemaining} />
      )}
      <button
        className="resize-handle"
        aria-label={`Resize ${entry.title} break`}
        title="Drag to adjust the end; cannot end before now"
        onPointerDown={(event) => begin(event, "resize")}
      >
        <GripHorizontal size={13} />
      </button>
    </div>
  );
}
