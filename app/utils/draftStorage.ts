import type {
  AudioOverlay,
  Clip,
  ClipAdjustments,
  ExportMode,
  ExportPreset,
  TextOverlay,
  TransitionSettings,
  WatermarkOverlay,
} from "../types/editor";

const DB_NAME = "quickcut-drafts";
const DB_VERSION = 1;
const STORE_NAME = "drafts";
const DRAFT_KEY = "autosave";

/** Avoid exhausting browser IndexedDB quota on very large raw videos */
export const MAX_DRAFT_BYTES = 400 * 1024 * 1024; // 400 MB

export interface PersistedClip {
  id: string;
  file: Blob;
  name: string;
  type: string;
  duration: number;
  width: number;
  height: number;
  cuts: number[];
  removedSegments: number[];
  adjustments: ClipAdjustments;
}

export interface PersistedAudioOverlay {
  file: Blob;
  name: string;
  type: string;
  volume: number;
  ducking: boolean;
  duckAmount: number;
  startTime: number;
  endTime: number | null;
}

export interface PersistedWatermark {
  enabled: boolean;
  text: string;
  imageFile: Blob | null;
  imageName: string | null;
  imageType: string | null;
  position: WatermarkOverlay["position"];
  opacity: number;
}

export interface PersistedDraft {
  projectName: string;
  exportMode: ExportMode;
  exportPreset: ExportPreset;
  transitions: TransitionSettings;
  clips: PersistedClip[];
  audioOverlay: PersistedAudioOverlay | null;
  textOverlays: TextOverlay[];
  watermark: PersistedWatermark;
  savedAt: number;
}

export interface DraftSummary {
  projectName: string;
  clipCount: number;
  savedAt: number;
}

export function estimateDraftSizeBytes(
  clips: Clip[],
  audioOverlay: AudioOverlay | null,
  watermark: WatermarkOverlay
): number {
  let total = 0;
  for (const c of clips) total += c.file.size;
  if (audioOverlay) total += audioOverlay.file.size;
  if (watermark.imageFile) total += watermark.imageFile.size;
  return total;
}

export function serializeDraft(input: {
  projectName: string;
  exportMode: ExportMode;
  exportPreset: ExportPreset;
  transitions: TransitionSettings;
  clips: Clip[];
  audioOverlay: AudioOverlay | null;
  textOverlays: TextOverlay[];
  watermark: WatermarkOverlay;
}): PersistedDraft {
  return {
    projectName: input.projectName,
    exportMode: input.exportMode,
    exportPreset: input.exportPreset,
    transitions: input.transitions,
    clips: input.clips.map((c) => ({
      id: c.id,
      file: c.file,
      name: c.name,
      type: c.file.type || "video/mp4",
      duration: c.duration,
      width: c.width,
      height: c.height,
      cuts: c.cuts,
      removedSegments: c.removedSegments,
      adjustments: c.adjustments,
    })),
    audioOverlay: input.audioOverlay
      ? {
          file: input.audioOverlay.file,
          name: input.audioOverlay.name,
          type: input.audioOverlay.file.type || "audio/mpeg",
          volume: input.audioOverlay.volume,
          ducking: input.audioOverlay.ducking,
          duckAmount: input.audioOverlay.duckAmount,
          startTime: input.audioOverlay.startTime,
          endTime: input.audioOverlay.endTime,
        }
      : null,
    textOverlays: input.textOverlays,
    watermark: {
      enabled: input.watermark.enabled,
      text: input.watermark.text,
      imageFile: input.watermark.imageFile,
      imageName: input.watermark.imageFile?.name ?? null,
      imageType: input.watermark.imageFile?.type ?? null,
      position: input.watermark.position,
      opacity: input.watermark.opacity,
    },
    savedAt: Date.now(),
  };
}

function openDraftDb(): Promise<IDBDatabase | null> {
  if (typeof window === "undefined" || !("indexedDB" in window)) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function saveDraft(draft: PersistedDraft): Promise<boolean> {
  const db = await openDraftDb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).put(draft, DRAFT_KEY);
      tx.oncomplete = () => {
        db.close();
        resolve(true);
      };
      tx.onerror = () => {
        db.close();
        resolve(false);
      };
      tx.onabort = () => {
        db.close();
        resolve(false);
      };
    } catch {
      db.close();
      resolve(false);
    }
  });
}

export async function loadDraft(): Promise<PersistedDraft | null> {
  const db = await openDraftDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).get(DRAFT_KEY);
      req.onsuccess = () => {
        const val = req.result as PersistedDraft | undefined;
        db.close();
        resolve(val && Array.isArray(val.clips) && val.clips.length > 0 ? val : null);
      };
      req.onerror = () => {
        db.close();
        resolve(null);
      };
    } catch {
      db.close();
      resolve(null);
    }
  });
}

export async function clearDraft(): Promise<void> {
  const db = await openDraftDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).delete(DRAFT_KEY);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}
