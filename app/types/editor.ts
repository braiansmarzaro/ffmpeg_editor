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
  const sortedCuts = [...cuts]
    .filter((c) => c > 0.01 && c < duration - 0.01)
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
