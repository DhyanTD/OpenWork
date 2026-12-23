import { useState } from "react";
import { sessionDuration } from "./api";
import type { Snapshot, Task } from "./contracts";

export function remainingWork(task: Task, snapshot: Snapshot) {
  return (
    snapshot.forecast.forecasts.find((f) => f.task_id === task.id)
      ?.remaining_seconds ?? task.estimate_seconds
  );
}

export function useRemainingWork(task: Task, snapshot: Snapshot) {
  const remaining = remainingWork(task, snapshot);
  // A blank override preserves the precise estimate, including live timer updates.
  const [minutes, setMinutes] = useState("");
  const required = remaining === 0;
  const seconds = minutes ? Number(minutes) * 60 : undefined;
  const field = (
    <>
      <div className="form-row remaining-work">
        <label>
          Remaining work (min)
          <input
            type="number"
            min={1}
            max={525600}
            step={1}
            required={required}
            placeholder={
              required
                ? "Enter minutes"
                : `Keep ${sessionDuration(remaining * 1000)}`
            }
            value={minutes}
            onChange={(event) => setMinutes(event.target.value)}
          />
        </label>
        <div className="actions move-day-shortcuts">
          {[15, 30, 60].map((value) => (
            <button
              key={value}
              type="button"
              className="button small"
              aria-pressed={Number(minutes) === value}
              onClick={() => setMinutes(String(value))}
            >
              {value === 60 ? "1h" : `${value}m`}
            </button>
          ))}
        </div>
      </div>
      {required && (
        <p className="hint">
          Estimate used up. Enter only the time still needed.
        </p>
      )}
    </>
  );
  return { field, seconds, required, missing: required && !minutes };
}
