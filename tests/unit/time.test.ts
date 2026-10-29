import { describe, expect, it } from "vitest";
import { duration, localDate, localInput } from "../../src/api";
describe("work-date display boundaries", () => {
  it("uses the recorded timezone instead of the UTC calendar date", () => {
    const at = Date.parse("2026-10-29T20:00:00Z");
    expect(localDate(at, "Asia/Kolkata")).toBe("2026-10-30");
    expect(localDate(at, "UTC")).toBe("2026-10-29");
    expect(localInput(at, "Asia/Kolkata")).toBe("2026-10-30T01:30");
  });
  it("does not display a fabricated minute for short or negative intervals", () => {
    expect(duration(20)).toBe("0m");
    expect(duration(-15)).toBe("0m");
    expect(duration(5430)).toBe("1h 30m");
  });
});
