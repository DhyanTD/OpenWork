import type { Segment } from "./contracts";
export type SegmentPosition = {
  segment: Segment;
  top: number;
  height: number;
  column: number;
  columns: number;
};
// Only display rectangles can overlap: minimum click targets must not obscure
// adjacent short records. Source timestamps and accounting are never changed.
export function arrangeSegments(
  segments: Segment[],
  from: number,
  to: number,
  at: number,
  pixelsPerHour: number,
  minimumHeight: number,
): SegmentPosition[] {
  const entries = segments
    .filter((segment) => segment.start < to && (segment.end ?? at) > from)
    .map((segment) => ({
      segment,
      top: Math.max(0, ((segment.start - from) / 3_600_000) * pixelsPerHour),
      height: Math.max(
        minimumHeight,
        ((Math.min(segment.end ?? at, to) - Math.max(segment.start, from)) /
          3_600_000) *
          pixelsPerHour,
      ),
      column: 0,
      columns: 1,
    }))
    .sort((a, b) => a.top - b.top || a.segment.start - b.segment.start);
  let cluster: SegmentPosition[] = [];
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
