import type { Segment } from "./contracts";
export type IntervalPosition<T> = {
  item: T;
  top: number;
  height: number;
  column: number;
  columns: number;
};
// The shaded time span must follow the axis even when its label needs more room.
export function intervalGeometry(
  start: number,
  end: number,
  from: number,
  to: number,
  pixelsPerHour: number,
) {
  return {
    top: Math.max(0, ((start - from) / 3_600_000) * pixelsPerHour),
    height:
      (Math.max(0, Math.min(end, to) - Math.max(start, from)) / 3_600_000) *
      pixelsPerHour,
  };
}
// Minimum label/interaction rectangles only determine horizontal staggering.
// Use intervalGeometry for the visible planned/break span, never this hit height.
export function arrangeIntervals<
  T extends { start: number; end: number | null },
>(
  intervals: T[],
  from: number,
  to: number,
  at: number,
  pixelsPerHour: number,
  minimumHeight: number | ((item: T) => number),
): IntervalPosition<T>[] {
  const entries = intervals
    .filter((item) => item.start < to && (item.end ?? at) > from)
    .map((item) => {
      const geometry = intervalGeometry(
        item.start,
        item.end ?? at,
        from,
        to,
        pixelsPerHour,
      );
      return {
        item,
        top: geometry.top,
        height: Math.max(
          typeof minimumHeight === "number"
            ? minimumHeight
            : minimumHeight(item),
          geometry.height,
        ),
        column: 0,
        columns: 1,
      };
    })
    .sort((a, b) => a.top - b.top || a.item.start - b.item.start);
  let cluster: IntervalPosition<T>[] = [];
  let ends: number[] = [];
  function finish() {
    for (const item of cluster) item.columns = ends.length;
    cluster = [];
    ends = [];
  }
  for (const entry of entries) {
    if (ends.length && ends.every((end) => end <= entry.top)) finish();
    let column = ends.findIndex((end) => end <= entry.top);
    if (column < 0) column = ends.length;
    ends[column] = entry.top + entry.height;
    entry.column = column;
    cluster.push(entry);
  }
  finish();
  return entries;
}
export function arrangeSegments(
  segments: Segment[],
  from: number,
  to: number,
  at: number,
  pixelsPerHour: number,
  minimumHeight: number,
) {
  const entries: { start: number; end: number | null; sessions: Segment[] }[] =
    [];
  const shortFocus = (segment: Segment) =>
    segment.end !== null &&
    segment.start >= from &&
    segment.end <= to &&
    segment.end - segment.start <= 10 * 60_000 &&
    segment.source === "timer" &&
    segment.status === "confirmed" &&
    segment.interruption_id === null &&
    segment.activity.category === "focus";
  const visible = segments
    .filter(
      (segment) =>
        !segment.superseded && segment.start < to && (segment.end ?? at) > from,
    )
    .sort((a, b) => a.start - b.start);
  for (const segment of visible) {
    const previous = entries.at(-1);
    if (
      previous &&
      previous.end !== null &&
      shortFocus(previous.sessions[0]) &&
      shortFocus(segment) &&
      segment.start >= previous.end &&
      segment.start - previous.end <= 5 * 60_000 &&
      intervalGeometry(previous.start, segment.start, from, to, pixelsPerHour)
        .height < minimumHeight
    ) {
      previous.sessions.push(segment);
      previous.end = segment.end;
    } else {
      entries.push({
        start: segment.start,
        end: segment.end,
        sessions: [segment],
      });
    }
  }
  return arrangeIntervals(entries, from, to, at, pixelsPerHour, (entry) =>
    entry.sessions.length > 1 ? Math.min(24, minimumHeight) : minimumHeight,
  );
}
