import { useId, useRef, useState } from "react";
import { Clock, X } from "lucide-react";

const hours = Array.from({ length: 24 }, (_, hour) =>
  String(hour).padStart(2, "0"),
);
const minutes = Array.from({ length: 60 }, (_, minute) =>
  String(minute).padStart(2, "0"),
);

export function TimePicker({
  label,
  value,
  onChange,
  allowEndOfDay = false,
}: {
  label: string;
  value: string;
  onChange: (time: string) => void;
  allowEndOfDay?: boolean;
}) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const hourList = useRef<HTMLSelectElement>(null);
  const [draft, setDraft] = useState("00:00");
  const [hour, minute] = draft.split(":");

  function close() {
    popup.current?.hidePopover();
    trigger.current?.focus({ preventScroll: true });
  }

  function apply() {
    close();
    if (draft !== value) onChange(draft);
  }

  return (
    <>
      <button
        type="button"
        ref={trigger}
        className="time-picker-button"
        aria-label={label}
        aria-describedby={`${id}-value`}
        popoverTarget={id}
        onClick={(event) => {
          const panel = popup.current;
          if (!panel || panel.matches(":popover-open")) return;
          setDraft(value || "00:00");
          const bounds = event.currentTarget.getBoundingClientRect();
          const { clientWidth, clientHeight } = document.documentElement;
          const width = Math.min(224, clientWidth - 16);
          const dialog = event.currentTarget
            .closest("dialog")
            ?.getBoundingClientRect();
          const right = Math.min(dialog?.right ?? clientWidth, clientWidth);
          const below = clientHeight - bounds.bottom;
          const above = bounds.top;
          const openBelow = below >= 226 || below >= above;
          Object.assign(panel.style, {
            width: `${width}px`,
            left: `${Math.max(8, Math.min(bounds.left, right - width - 8))}px`,
            top: openBelow ? `${bounds.bottom + 4}px` : "auto",
            bottom: openBelow ? "auto" : `${clientHeight - bounds.top + 4}px`,
            maxHeight: `${(openBelow ? below : above) - 12}px`,
          });
        }}
        onKeyDown={(event) => {
          if (
            event.key === "ArrowDown" &&
            !popup.current?.matches(":popover-open")
          ) {
            event.preventDefault();
            event.currentTarget.click();
          }
        }}
      >
        <span id={`${id}-value`}>{value || "Choose time"}</span>
        <Clock size={14} aria-hidden="true" />
      </button>
      <div
        id={id}
        ref={popup}
        className="time-picker-popup"
        popover="auto"
        role="group"
        aria-label={`Choose ${label}`}
        onToggle={(event) => {
          if (event.newState !== "open") return;
          hourList.current?.focus({ preventScroll: true });
          for (const list of event.currentTarget.querySelectorAll("select")) {
            list.selectedOptions[0]?.scrollIntoView({ block: "nearest" });
          }
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            close();
          } else if (
            event.key === "Enter" &&
            event.target instanceof HTMLSelectElement
          ) {
            event.preventDefault();
            apply();
          }
        }}
      >
        <div className="time-picker-columns">
          <label>
            Hour
            <select
              ref={hourList}
              size={5}
              value={hour}
              onChange={(event) => {
                const next = event.target.value;
                setDraft(`${next}:${next === "24" ? "00" : minute}`);
              }}
            >
              {hours.map((value) => (
                <option key={value}>{value}</option>
              ))}
              {allowEndOfDay && <option>24</option>}
            </select>
          </label>
          <label>
            Minute
            <select
              size={5}
              value={minute}
              disabled={hour === "24"}
              onChange={(event) => setDraft(`${hour}:${event.target.value}`)}
            >
              {minutes.map((value) => (
                <option key={value}>{value}</option>
              ))}
            </select>
          </label>
        </div>
        <button type="button" className="button primary" onClick={apply}>
          Set time
        </button>
      </div>
    </>
  );
}

export function DateTimeField({
  title,
  name,
  value,
  required,
  disabled = false,
  onChange,
}: {
  title: string;
  name: "Start" | "End" | "Due";
  value: string;
  required: boolean;
  disabled?: boolean;
  onChange: (value: string) => void;
}) {
  const [date = "", time = ""] = value.split("T");
  function change(day: string, clock: string) {
    onChange(day || clock ? `${day}T${clock}` : "");
  }
  return (
    <fieldset className="task-date-time" disabled={disabled}>
      <legend>{title}</legend>
      <div className="task-date-time-inputs">
        <input
          type="date"
          aria-label={`${name} date`}
          value={date}
          required={required}
          onChange={(event) => change(event.target.value, time)}
        />
        <TimePicker
          label={`${name} time`}
          value={time}
          onChange={(clock) => change(date, clock)}
        />
        {name === "Due" && !required && value && (
          <button
            className="icon-button"
            type="button"
            aria-label="Clear due time"
            title="Clear due time"
            onClick={() => onChange("")}
          >
            <X size={14} />
          </button>
        )}
      </div>
    </fieldset>
  );
}
