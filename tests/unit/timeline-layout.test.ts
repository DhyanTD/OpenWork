import { describe, expect, it } from "vitest";
import { arrangeIntervals, arrangeSegments } from "../../src/timeline-layout";
import type { Segment } from "../../src/contracts";
function segment(id: string, start: number, end: number): Segment {
  return {
    id,
    start,
    end,
    activity: {
      title: id,
      task_id: null,
      project_id: null,
      category: "support",
      notes: "",
    },
    timezone: "UTC",
    interruption_id: null,
    status: "confirmed",
    source: "timer",
    supersedes: null,
    superseded: false,
  };
}
describe("short actual records", () => {
  it("keeps adjacent minimum-size targets selectable without changing actual time", () => {
    const records = [
      segment("a", 0, 10_000),
      segment("b", 10_000, 20_000),
      segment("c", 20_000, 30_000),
    ];
    const original = structuredClone(records);
    const positions = arrangeSegments(records, 0, 3_600_000, 3_600_000, 70, 24);
    expect(new Set(positions.map((p) => p.column)).size).toBe(3);
    expect(positions.every((p) => p.columns === 3)).toBe(true);
    expect(records).toEqual(original);
  });
  it("reuses full width when the display targets no longer intersect", () => {
    const positions = arrangeSegments(
      [segment("a", 0, 60_000), segment("b", 1_800_000, 2_400_000)],
      0,
      3_600_000,
      3_600_000,
      70,
      24,
    );
    expect(positions.map((p) => p.columns)).toEqual([1, 1]);
  });
});

it("keeps adjacent short reservations and break chips individually selectable", () => {
  const source = [
    { start: 0, end: 600000 },
    { start: 600000, end: 1200000 },
  ];
  const saved = structuredClone(source);
  const positions = arrangeIntervals(source, 0, 3600000, 0, 70, 31);
  expect(positions.map((p) => p.column)).toEqual([0, 1]);
  expect(positions.every((p) => p.columns === 2)).toBe(true);
  expect(source).toEqual(saved);
});
