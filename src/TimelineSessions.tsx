import { useId, useRef } from "react";
import { ChevronRight, Pencil } from "lucide-react";
import { clock, sessionDuration } from "./api";
import type { Segment } from "./contracts";
import type { IntervalPosition } from "./timeline-layout";

export function TimelineSessions({
  sessions,
  joined,
  position,
  timezone,
  inspect,
  edit,
}: {
  sessions: Segment[];
  joined: boolean;
  position: Omit<IntervalPosition<unknown>, "item">;
  timezone: string;
  inspect: (segment: Segment) => void;
  edit?: (segment: Segment) => void;
}) {
  const id = useId();
  const panel = useRef<HTMLDivElement>(null);
  const start = clock(sessions[0].start, timezone);
  const end = clock(sessions.at(-1)!.end!, timezone);
  const range = start === end ? start : `${start}–${end}`;
  return (
    <>
      <div
        className="timeline-sessions"
        style={{
          top: position.top,
          left: `calc(${(position.column / position.columns) * 100}% + 3px)`,
          right: `calc(${((position.columns - position.column - 1) / position.columns) * 100}% + 3px)`,
        }}
      >
        <button
          type="button"
          className={
            joined ? "actual-block joined-record" : "timeline-sessions-trigger"
          }
          data-task-id={joined ? sessions[0].activity.task_id : undefined}
          style={joined ? { height: position.height } : undefined}
          popoverTarget={id}
          title={range}
          onClick={(event) => {
            if (!panel.current) return;
            const bounds = event.currentTarget.getBoundingClientRect();
            const width = document.documentElement.clientWidth;
            const height = document.documentElement.clientHeight;
            const panelWidth = Math.min(320, width - 16);
            const below = height - bounds.bottom;
            const above = bounds.top;
            const openBelow = below >= 220 || below >= above;
            Object.assign(panel.current.style, {
              left: `${Math.max(8, Math.min(bounds.left, width - panelWidth - 8))}px`,
              top: openBelow ? `${bounds.bottom + 4}px` : "auto",
              bottom: openBelow ? "auto" : `${height - bounds.top + 4}px`,
              width: `${panelWidth}px`,
              maxHeight: `${(openBelow ? below : above) - 12}px`,
            });
          }}
        >
          {joined ? (
            <>
              <strong className="block-title">
                <span>{sessions[0].activity.title}</span>
                <ChevronRight size={12} aria-hidden="true" />
              </strong>
              <time className="block-time">
                {range} ·{" "}
                {sessionDuration(sessions.at(-1)!.end! - sessions[0].start)}
              </time>
            </>
          ) : (
            <>
              <ChevronRight size={12} aria-hidden="true" />
              <span>{sessions.length} sessions</span>
              <time className="timeline-sessions-range">{range}</time>
            </>
          )}
        </button>
      </div>
      <div
        id={id}
        ref={panel}
        popover="auto"
        className="timeline-sessions-panel"
        role="group"
        aria-label={`Recorded sessions at ${range}`}
        onToggle={(event) => {
          if (event.newState === "open")
            event.currentTarget
              .querySelector("button")
              ?.focus({ preventScroll: true });
        }}
      >
        {sessions.map((segment) => (
          <div className="timeline-session-row" key={segment.id}>
            <button
              className="timeline-session-record"
              onClick={() => {
                panel.current?.hidePopover();
                inspect(segment);
              }}
            >
              <strong>{segment.activity.title}</strong>
              <span>
                {clock(segment.start, timezone, true)}–
                {clock(segment.end!, timezone, true)} ·{" "}
                {sessionDuration(segment.end! - segment.start)}
              </span>
            </button>
            {edit && (
              <button
                type="button"
                className="icon-button"
                aria-label={`Edit recorded time for ${segment.activity.title} at ${clock(segment.start, timezone, true)}`}
                title="Edit recorded time"
                onClick={() => {
                  panel.current?.hidePopover();
                  edit(segment);
                }}
              >
                <Pencil size={13} aria-hidden="true" />
              </button>
            )}
          </div>
        ))}
      </div>
    </>
  );
}
