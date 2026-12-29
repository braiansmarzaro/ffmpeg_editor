import { describe, it, expect } from "vitest";
import {
  DEFAULT_CLIP_ADJUSTMENTS,
  DEFAULT_EXPORT_PRESET,
  DEFAULT_TRANSITIONS,
  DEFAULT_WATERMARK,
  getCrfForQuality,
  getExportFileMeta,
  getSegments,
  getTargetDimensions,
  hasActiveEffects,
  hasClipAdjustments,
  mapGlobalTimeToKeptTime,
  mapIntervalToKeptIntervals,
  type ExportOptions,
} from "./editor";

describe("getSegments", () => {
  it("returns empty array for zero or negative duration", () => {
    expect(getSegments(0, [], [])).toEqual([]);
    expect(getSegments(-5, [1], [])).toEqual([]);
  });

  it("splits duration by sorted cuts and marks removed segments", () => {
    const segs = getSegments(10, [6, 2], [1]);
    expect(segs).toEqual([
      { start: 0, end: 2, kept: true },
      { start: 2, end: 6, kept: false },
      { start: 6, end: 10, kept: true },
    ]);
  });

  it("preserves precise sub-50ms boundaries", () => {
    const segs = getSegments(10, [0.04, 9.96], [0, 2]);
    expect(segs).toHaveLength(3);
    expect(segs[1]).toEqual({ start: 0.04, end: 9.96, kept: true });
  });
});

describe("kept-time mapping", () => {
  const ranges = [
    { start: 0, end: 2 },
    { start: 5, end: 8 },
    { start: 10, end: 12 },
  ];

  it("maps global timestamps to cumulative kept playback time", () => {
    expect(mapGlobalTimeToKeptTime(0, ranges)).toBe(0);
    expect(mapGlobalTimeToKeptTime(1.5, ranges)).toBe(1.5);
    // Inside removed gap [2, 5] clamps to cumulative end of first range (2)
    expect(mapGlobalTimeToKeptTime(3.5, ranges)).toBe(2);
    expect(mapGlobalTimeToKeptTime(6.5, ranges)).toBe(3.5);
    expect(mapGlobalTimeToKeptTime(12, ranges)).toBe(7);
  });

  it("maps caption intervals across removed gaps and splits/clips them", () => {
    // Caption entirely inside kept range [5, 8] -> [2, 5]
    expect(mapIntervalToKeptIntervals(6, 7, ranges)).toEqual([
      { start: 3, end: 4 },
    ]);

    // Caption entirely inside removed gap [2, 5] -> dropped
    expect(mapIntervalToKeptIntervals(2.5, 4.5, ranges)).toEqual([]);

    // Caption spanning across gap [1, 6] -> merges contiguous output [1, 2] + [2, 3] = [1, 3]
    expect(mapIntervalToKeptIntervals(1, 6, ranges)).toEqual([
      { start: 1, end: 3 },
    ]);
  });

  it("accounts for per-clip playback speed in kept-time mapping", () => {
    const fastRanges = [{ start: 0, end: 10, speed: 2 }];
    expect(mapGlobalTimeToKeptTime(6, fastRanges)).toBe(3);
    expect(mapGlobalTimeToKeptTime(10, fastRanges)).toBe(5);
    expect(mapIntervalToKeptIntervals(6, 8, fastRanges)).toEqual([
      { start: 3, end: 4 },
    ]);
  });
});

describe("export helpers", () => {
  it("computes even target dimensions for rotation, aspect ratio, and resolution cap", () => {
    expect(getTargetDimensions(1920, 1080, "720p")).toEqual({
      width: 1280,
      height: 720,
    });
    expect(getTargetDimensions(1920, 1080, "original", "9:16")).toEqual({
      width: 608,
      height: 1080,
    });
    expect(getTargetDimensions(1920, 1080, "original", "1:1")).toEqual({
      width: 1080,
      height: 1080,
    });
    expect(getTargetDimensions(1920, 1080, "original", "original", 90)).toEqual(
      { width: 1080, height: 1920 }
    );
  });

  it("detects clip adjustments and active effects", () => {
    expect(hasClipAdjustments(DEFAULT_CLIP_ADJUSTMENTS)).toBe(false);
    expect(
      hasClipAdjustments({ ...DEFAULT_CLIP_ADJUSTMENTS, speed: 1.5 })
    ).toBe(true);
    expect(
      hasClipAdjustments({ ...DEFAULT_CLIP_ADJUSTMENTS, flipH: true })
    ).toBe(true);

    const baseOpts: ExportOptions = {
      mode: "copy",
      preset: DEFAULT_EXPORT_PRESET,
      transitions: DEFAULT_TRANSITIONS,
      audioOverlay: null,
      textOverlays: [],
      watermark: DEFAULT_WATERMARK,
    };
    expect(hasActiveEffects(baseOpts)).toBe(false);
    expect(
      hasActiveEffects({
        ...baseOpts,
        transitions: { ...DEFAULT_TRANSITIONS, fadeInDuration: 1 },
      })
    ).toBe(true);
  });

  it("returns expected CRF and format metadata", () => {
    expect(getCrfForQuality("high")).toBe(18);
    expect(getCrfForQuality("medium")).toBe(23);
    expect(getCrfForQuality("low")).toBe(28);
    expect(getExportFileMeta("mp4")).toEqual({ ext: "mp4", mimeType: "video/mp4" });
    expect(getExportFileMeta("webm")).toEqual({ ext: "webm", mimeType: "video/webm" });
    expect(getExportFileMeta("gif")).toEqual({ ext: "gif", mimeType: "image/gif" });
    expect(getExportFileMeta("mp3")).toEqual({ ext: "mp3", mimeType: "audio/mpeg" });
  });
});
