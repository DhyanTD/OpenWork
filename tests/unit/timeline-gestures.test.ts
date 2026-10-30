import { expect, it } from "vitest";
import { resizeEnd } from "../../src/timeline-gestures";

it("extends and contracts a started interval while retaining its start", () => {
  expect(resizeEnd(0, 3_600_000, 600_000, 1_230_000)).toBe(4_200_000);
  expect(resizeEnd(0, 3_600_000, -600_000, 1_230_000)).toBe(3_000_000);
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
