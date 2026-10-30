// Keep the end beyond the live clock, rounded up to a displayed minute so the
// proposal can be reviewed. Rust checks the clock again when it is applied.
export function resizeEnd(
  start: number,
  end: number,
  delta: number,
  now: number,
): number {
  return Math.max(
    end + delta,
    start + 60_000,
    Math.ceil((now + 1) / 60_000) * 60_000,
  );
}

export type TimeRange = { start: number; end: number };

// Recorded work stays in the past; moving preserves duration. Validation and
// correction history are owned by Rust when the reviewed change is saved.
export function recordedRange(
  range: TimeRange,
  delta: number,
  mode: "move" | "resize",
  now: number,
): TimeRange {
  if (mode === "move") {
    const shift = Math.min(delta, now - range.end);
    return { start: range.start + shift, end: range.end + shift };
  }
  return {
    start: range.start,
    end: Math.min(now, Math.max(range.start + 1, range.end + delta)),
  };
}
