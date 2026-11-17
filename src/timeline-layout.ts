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
  minimumHeight: number,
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
        height: Math.max(minimumHeight, geometry.height),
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
  return arrangeIntervals(
    segments,
    from,
    to,
    at,
    pixelsPerHour,
    minimumHeight,
  ).map(({ item, ...position }) => ({ segment: item, ...position }));
}
