export interface Segment {
  start: number;
  end: number;
  kept: boolean;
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
}

export type ExportMode = "copy" | "reencode";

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
}

export const LARGE_FILE_THRESHOLD_BYTES = 500 * 1024 * 1024; // 500 MB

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

/**
 * Maps a point on the untrimmed global timeline to cumulative kept playback time.
 */
export function mapGlobalTimeToKeptTime(
  globalTime: number,
  keptGlobalRanges: TimeInterval[]
): number {
  let keptCursor = 0;
  for (const range of keptGlobalRanges) {
    if (globalTime <= range.start) {
      return keptCursor;
    }
    if (globalTime < range.end) {
      return keptCursor + (globalTime - range.start);
    }
    keptCursor += range.end - range.start;
  }
  return keptCursor;
}

/**
 * Maps an interval [start, end] on the untrimmed global timeline onto one or more
 * contiguous intervals on the concatenated kept output timeline.
 */
export function mapIntervalToKeptIntervals(
  start: number,
  end: number,
  keptGlobalRanges: TimeInterval[]
): TimeInterval[] {
  const mapped: TimeInterval[] = [];
  let keptCursor = 0;

  for (const range of keptGlobalRanges) {
    const overlapStart = Math.max(start, range.start);
    const overlapEnd = Math.min(end, range.end);
    if (overlapEnd > overlapStart + 0.0005) {
      const outStart = keptCursor + (overlapStart - range.start);
      const outEnd = keptCursor + (overlapEnd - range.start);
      const prev = mapped[mapped.length - 1];
      if (prev && Math.abs(prev.end - outStart) < 0.001) {
        prev.end = outEnd;
      } else {
        mapped.push({ start: outStart, end: outEnd });
      }
    }
    keptCursor += range.end - range.start;
  }

  return mapped;
}
