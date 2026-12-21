import { describe, expect, it } from "vitest";
import {
  arrangeIntervals,
  arrangeSegments,
  intervalGeometry,
} from "../../src/timeline-layout";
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
  it("keeps a split timer and its manual edit together only for continuous work on the same task", () => {
    const minute = 60_000;
    const part = (id: string, start: number, end: number, manual = false) => {
      const record = segment(id, start * minute, end * minute);
      return {
        ...record,
        source: manual ? "manual" : "timer",
        supersedes: manual ? null : "original",
        activity: { ...record.activity, task_id: "ticket", category: "focus" },
      };
    };
    const records = [
      part("first", 0, 35),
      part("edit", 35, 39, true),
      part("last", 39, 65),
    ];
    const layout = () =>
      arrangeSegments(records, 0, 90 * minute, 90 * minute, 70, 40);
    expect(layout()).toHaveLength(1);
    expect(layout()[0].item).toMatchObject({
      joined: true,
      start: 0,
      end: 65 * minute,
      sessions: records,
    });
    records.pop();
    expect(layout()[0].item.end).toBe(39 * minute);
    records[1].activity.task_id = "different";
    expect(layout()).toHaveLength(2);
    records[1] = part("gap", 36, 39, true);
    expect(layout()).toHaveLength(2);
  });
  it("groups nearby focus timer sessions without merging records or absorbing breaks and live work", () => {
    const minute = 60_000;
    const focus = (id: string, start: number, end: number) => {
      const record = segment(id, start, end);
      return { ...record, activity: { ...record.activity, category: "focus" } };
    };
    const records = [
      focus("first", 0, 20_000),
      focus("second", minute, 2 * minute),
      focus("third", 3 * minute, 4 * minute),
      { ...focus("discarded", 4 * minute, 5 * minute), superseded: true },
      focus("isolated", 17 * minute, 18 * minute),
      segment("support", 18 * minute, 19 * minute),
      focus("after support", 19 * minute, 20 * minute),
      { ...focus("live", 21 * minute, 22 * minute), end: null },
    ];
    const original = structuredClone(records);
    const positions = arrangeSegments(
      records,
      0,
      3_600_000,
      25 * minute,
      70,
      40,
    );
    expect(
      positions.map(({ item }) => item.sessions.map(({ id }) => id)),
    ).toEqual([
      ["first", "second", "third"],
      ["isolated"],
      ["support"],
      ["after support"],
      ["live"],
    ]);
    expect(positions[0].item.end).toBe(4 * minute);
    expect(positions[0].height).toBe(24);
    expect(records).toEqual(original);
  });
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

describe("time-accurate planned spans", () => {
  it.each([35, 70])(
    "keeps task and coffee edges touching at %s pixels per hour",
    (scale) => {
      const minute = 60000;
      const prefix = intervalGeometry(0, 24 * minute, 0, 3600000, scale);
      const pause = intervalGeometry(
        24 * minute,
        44 * minute,
        0,
        3600000,
        scale,
      );
      const resumed = intervalGeometry(
        44 * minute,
        60 * minute,
        0,
        3600000,
        scale,
      );
      expect(prefix.top + prefix.height).toBeCloseTo(pause.top);
      expect(pause.top + pause.height).toBeCloseTo(resumed.top);
      expect(pause.height).toBeCloseTo(scale / 3);
    },
  );
  it("clips overnight spans at the visible date without inflating sub-minute work", () => {
    expect(intervalGeometry(-60000, 30000, 0, 3600000, 70)).toEqual({
      top: 0,
      height: 70 / 120,
    });
    expect(intervalGeometry(3540000, 3660000, 0, 3600000, 70)).toEqual({
      top: (59 / 60) * 70,
      height: 70 / 60,
    });
  });
});
