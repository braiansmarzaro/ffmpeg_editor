export interface Segment {
  start: number;
  end: number;
  kept: boolean;
}

export type AspectRatioPreset = "original" | "16:9" | "9:16" | "1:1";
export type ClipRotation = 0 | 90 | 180 | 270;

export interface ClipAdjustments {
  speed: number;
  volume: number;
  muted: boolean;
  aspectRatio: AspectRatioPreset;
  rotation: ClipRotation;
  flipH: boolean;
  flipV: boolean;
}

export interface Clip {
  id: string;
  file: File;
  url: string;
  name: string;
  duration: number;
  width: number;
  height: number;
  cuts: number[];
  removedSegments: number[];
  thumbnails: string[];
  waveform: number[];
  adjustments: ClipAdjustments;
}

export type ExportMode = "copy" | "reencode";
export type ExportFormat = "mp4" | "webm" | "gif" | "mp3";
export type ExportResolution = "original" | "1080p" | "720p" | "480p";
export type ExportQuality = "high" | "medium" | "low";

export interface ExportPreset {
  format: ExportFormat;
  resolution: ExportResolution;
  quality: ExportQuality;
}

export interface TransitionSettings {
  fadeInDuration: number;
  fadeOutDuration: number;
  audioFadeIn: boolean;
  audioFadeOut: boolean;
}

export interface AudioOverlay {
  file: File;
  name: string;
  url: string;
  volume: number;
  ducking: boolean;
  duckAmount: number;
  /** Start time on the timeline (seconds) */
  startTime: number;
  /** End time on the timeline (seconds), or null for full timeline duration */
  endTime: number | null;
}

export type CaptionPosition = "top" | "center" | "bottom";

export interface TextOverlay {
  id: string;
  text: string;
  startTime: number;
  endTime: number;
  position: CaptionPosition;
  fontSize: number;
  color: string;
}

export type WatermarkPosition =
  | "top-left"
  | "top-right"
  | "bottom-left"
  | "bottom-right";

export interface WatermarkOverlay {
  enabled: boolean;
  text: string;
  imageFile: File | null;
  imageUrl: string | null;
  position: WatermarkPosition;
  opacity: number;
}

export interface ExportOptions {
  mode: ExportMode;
  preset: ExportPreset;
  transitions: TransitionSettings;
  audioOverlay: AudioOverlay | null;
  textOverlays: TextOverlay[];
  watermark: WatermarkOverlay;
}

export interface ClipExportSegment {
  clip: Clip;
  start: number;
  end: number;
  /** Start timestamp of this segment on the original global timeline */
  globalStart: number;
  /** End timestamp of this segment on the original global timeline */
  globalEnd: number;
}

export interface TimeInterval {
  start: number;
  end: number;
  /** Playback speed for this kept segment (defaults to 1) */
  speed?: number;
}

export const LARGE_FILE_THRESHOLD_BYTES = 500 * 1024 * 1024; // 500 MB

export const DEFAULT_CLIP_ADJUSTMENTS: ClipAdjustments = {
  speed: 1,
  volume: 1,
  muted: false,
  aspectRatio: "original",
  rotation: 0,
  flipH: false,
  flipV: false,
};

export const DEFAULT_EXPORT_PRESET: ExportPreset = {
  format: "mp4",
  resolution: "original",
  quality: "medium",
};

export const DEFAULT_TRANSITIONS: TransitionSettings = {
  fadeInDuration: 0,
  fadeOutDuration: 0,
  audioFadeIn: true,
  audioFadeOut: true,
};

export const DEFAULT_WATERMARK: WatermarkOverlay = {
  enabled: false,
  text: "QuickCut",
  imageFile: null,
  imageUrl: null,
  position: "bottom-right",
  opacity: 0.7,
};

export function hasClipAdjustments(adj: ClipAdjustments): boolean {
  return (
    Math.abs(adj.speed - 1) > 0.001 ||
    Math.abs(adj.volume - 1) > 0.001 ||
    adj.muted ||
    adj.aspectRatio !== "original" ||
    adj.rotation !== 0 ||
    adj.flipH ||
    adj.flipV
  );
}

export function hasNonDefaultPreset(preset: ExportPreset): boolean {
  return (
    preset.format !== "mp4" ||
    preset.resolution !== "original" ||
    preset.quality !== "medium"
  );
}

export function getCrfForQuality(quality: ExportQuality): number {
  switch (quality) {
    case "high":
      return 18;
    case "low":
      return 28;
    case "medium":
    default:
      return 23;
  }
}

export function getExportFileMeta(format: ExportFormat): {
  ext: string;
  mimeType: string;
} {
  switch (format) {
    case "webm":
      return { ext: "webm", mimeType: "video/webm" };
    case "gif":
      return { ext: "gif", mimeType: "image/gif" };
    case "mp3":
      return { ext: "mp3", mimeType: "audio/mpeg" };
    case "mp4":
    default:
      return { ext: "mp4", mimeType: "video/mp4" };
  }
}

export function getTargetDimensions(
  sourceWidth: number,
  sourceHeight: number,
  resolution: ExportResolution,
  aspectRatio: AspectRatioPreset = "original",
  rotation: ClipRotation = 0
): { width: number; height: number } {
  const baseW = sourceWidth > 0 ? sourceWidth : 1280;
  const baseH = sourceHeight > 0 ? sourceHeight : 720;

  // Swap width/height if rotated 90 or 270 degrees
  let w = rotation === 90 || rotation === 270 ? baseH : baseW;
  let h = rotation === 90 || rotation === 270 ? baseW : baseH;

  // Apply aspect ratio crop target
  if (aspectRatio !== "original") {
    const targetRatio =
      aspectRatio === "16:9" ? 16 / 9 : aspectRatio === "9:16" ? 9 / 16 : 1;
    const currentRatio = w / h;
    if (currentRatio > targetRatio) {
      w = Math.round(h * targetRatio);
    } else {
      h = Math.round(w / targetRatio);
    }
  }

  // Apply resolution scaling cap
  const maxHeight =
    resolution === "1080p"
      ? 1080
      : resolution === "720p"
        ? 720
        : resolution === "480p"
          ? 480
          : null;

  if (maxHeight !== null && h > maxHeight) {
    const scale = maxHeight / h;
    w = Math.round(w * scale);
    h = maxHeight;
  }

  // Ensure even dimensions for video codecs
  const evenW = Math.max(2, Math.floor(w / 2) * 2);
  const evenH = Math.max(2, Math.floor(h / 2) * 2);
  return { width: evenW, height: evenH };
}

export function getSegments(
  duration: number,
  cuts: number[],
  removedSegments: number[]
): Segment[] {
  if (duration <= 0) return [];
  const removedSet = new Set(removedSegments);
  const EPS = 0.0005;
  const sortedCuts = [...cuts]
    .filter((c) => c > EPS && c < duration - EPS)
    .sort((a, b) => a - b);
  const boundaries = [0, ...sortedCuts, duration];
  const segments: Segment[] = [];
  for (let i = 0; i < boundaries.length - 1; i++) {
    segments.push({
      start: boundaries[i],
      end: boundaries[i + 1],
      kept: !removedSet.has(i),
    });
  }
  return segments;
}

export function hasActiveEffects(options: ExportOptions): boolean {
  const { transitions, audioOverlay, textOverlays, watermark } = options;
  const hasTransitions =
    transitions.fadeInDuration > 0 || transitions.fadeOutDuration > 0;
  const hasAudio = audioOverlay !== null;
  const hasCaptions = textOverlays.some((t) => t.text.trim().length > 0);
  const hasWatermark =
    watermark.enabled &&
    (watermark.imageFile !== null || watermark.text.trim().length > 0);
  return hasTransitions || hasAudio || hasCaptions || hasWatermark;
}

export function needsReencodeForExport(
  clips: Clip[],
  options: ExportOptions
): boolean {
  return (
    options.mode === "reencode" ||
    hasActiveEffects(options) ||
    hasNonDefaultPreset(options.preset) ||
    clips.some((c) => hasClipAdjustments(c.adjustments))
  );
}

/**
 * Maps a point on the untrimmed global timeline to cumulative speed-weighted kept playback time.
 */
export function mapGlobalTimeToKeptTime(
  globalTime: number,
  keptGlobalRanges: TimeInterval[]
): number {
  let keptCursor = 0;
  for (const range of keptGlobalRanges) {
    const speed = Math.max(0.5, Math.min(2, range.speed ?? 1));
    if (globalTime <= range.start) {
      return keptCursor;
    }
    if (globalTime < range.end) {
      return keptCursor + (globalTime - range.start) / speed;
    }
    keptCursor += (range.end - range.start) / speed;
  }
  return keptCursor;
}

/**
 * Maps an interval [start, end] on the untrimmed global timeline onto one or more
 * contiguous speed-weighted intervals on the concatenated kept output timeline.
 */
export function mapIntervalToKeptIntervals(
  start: number,
  end: number,
  keptGlobalRanges: TimeInterval[]
): TimeInterval[] {
  const mapped: TimeInterval[] = [];
  let keptCursor = 0;

  for (const range of keptGlobalRanges) {
    const speed = Math.max(0.5, Math.min(2, range.speed ?? 1));
    const overlapStart = Math.max(start, range.start);
    const overlapEnd = Math.min(end, range.end);
    if (overlapEnd > overlapStart + 0.0005) {
      const outStart = keptCursor + (overlapStart - range.start) / speed;
      const outEnd = keptCursor + (overlapEnd - range.start) / speed;
      const prev = mapped[mapped.length - 1];
      if (prev && Math.abs(prev.end - outStart) < 0.001) {
        prev.end = outEnd;
      } else {
        mapped.push({ start: outStart, end: outEnd });
      }
    }
    keptCursor += (range.end - range.start) / speed;
  }

  return mapped;
}
