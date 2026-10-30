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
