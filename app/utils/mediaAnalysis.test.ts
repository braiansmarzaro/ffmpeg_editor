import { describe, it, expect } from "vitest";
import { formatTimeMs, parseTimeMs } from "./mediaAnalysis";

describe("formatTimeMs", () => {
  it("formats seconds with millisecond precision", () => {
    expect(formatTimeMs(0)).toBe("00:00.000");
    expect(formatTimeMs(5.25)).toBe("00:05.250");
    expect(formatTimeMs(65.042)).toBe("01:05.042");
  });

  it("clamps negative and non-finite inputs to zero", () => {
    expect(formatTimeMs(-3)).toBe("00:00.000");
    expect(formatTimeMs(Number.NaN)).toBe("00:00.000");
  });
});

describe("parseTimeMs", () => {
  it("parses pure seconds, MM:SS.mmm, and HH:MM:SS.mmm", () => {
    expect(parseTimeMs("12.345")).toBeCloseTo(12.345, 5);
    expect(parseTimeMs("01:05.500")).toBeCloseTo(65.5, 5);
    expect(parseTimeMs("01:02:03.250")).toBeCloseTo(3723.25, 5);
  });

  it("returns null for invalid strings", () => {
    expect(parseTimeMs("")).toBeNull();
    expect(parseTimeMs("abc")).toBeNull();
    expect(parseTimeMs("01:75.000")).toBeNull();
    expect(parseTimeMs("-5")).toBeNull();
  });
});
