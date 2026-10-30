import { expect, it } from "vitest";
import { recordedRange, resizeEnd } from "../../src/timeline-gestures";

it("extends and contracts a started interval while retaining its start", () => {
  expect(resizeEnd(0, 3_600_000, 600_000, 1_230_000)).toBe(4_200_000);
  expect(resizeEnd(0, 3_600_000, -600_000, 1_230_000)).toBe(3_000_000);
});

it("moves recorded time without changing its duration or moving its end into the future", () => {
  const source = { start: 100_123, end: 700_123 };
  expect(recordedRange(source, -300_000, "move", 900_000)).toEqual({
    start: -199_877,
    end: 400_123,
  });
  expect(recordedRange(source, 300_000, "move", 900_000)).toEqual({
    start: 300_000,
    end: 900_000,
  });
  expect(source).toEqual({ start: 100_123, end: 700_123 });
});

it("extends and contracts recorded time only between its start and now", () => {
  const source = { start: 100_123, end: 700_123 };
  expect(recordedRange(source, 300_000, "resize", 900_000)).toEqual({
    start: 100_123,
    end: 900_000,
  });
  expect(recordedRange(source, -300_000, "resize", 900_000)).toEqual({
    start: 100_123,
    end: 400_123,
  });
  expect(recordedRange(source, -900_000, "resize", 900_000)).toEqual({
    start: 100_123,
    end: 100_124,
  });
});
it("stops a past-end drag at the live minute boundary, including an overrun", () => {
  expect(resizeEnd(0, 3_600_000, -3_600_000, 1_230_000)).toBe(1_260_000);
  expect(resizeEnd(0, 600_000, 300_000, 1_230_000)).toBe(1_260_000);
  expect(resizeEnd(0, 3_600_000, -3_600_000, 1_260_000)).toBe(1_320_000);
});
it("keeps future reservations positive without rounding ordinary snapped changes", () => {
  expect(resizeEnd(3_600_123, 4_200_123, -300_000, 0)).toBe(3_900_123);
  expect(resizeEnd(3_600_123, 4_200_123, -900_000, 0)).toBe(3_660_123);
});
