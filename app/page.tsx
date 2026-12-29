"use client";

import { useState, useCallback, useRef, useMemo, useEffect } from "react";
import { AlertTriangle, History, Trash2, X } from "lucide-react";
import TopBar from "./components/TopBar";
import VideoPreview from "./components/VideoPreview";
import Timeline from "./components/Timeline";
import ClipProperties from "./components/ClipProperties";
import DropZone from "./components/DropZone";
import { useFFmpeg } from "./hooks/useFFmpeg";
import {
  DEFAULT_CLIP_ADJUSTMENTS,
  DEFAULT_EXPORT_PRESET,
  DEFAULT_TRANSITIONS,
  DEFAULT_WATERMARK,
  getExportFileMeta,
  getSegments,
  needsReencodeForExport,
  type AudioOverlay,
  type Clip,
  type ClipAdjustments,
  type ClipExportSegment,
  type ExportMode,
  type ExportPreset,
  type TextOverlay,
  type TransitionSettings,
  type WatermarkOverlay,
} from "./types/editor";
import {
  extractThumbnails,
  extractWaveform,
  getVideoMetadata,
} from "./utils/mediaAnalysis";
import {
  canRedo,
  canUndo,
  createHistory,
  pushHistory,
  redoHistory,
  undoHistory,
  type HistoryState,
} from "./utils/history";
import {
  clearDraft,
  estimateDraftSizeBytes,
  loadDraft,
  MAX_DRAFT_BYTES,
  saveDraft,
  serializeDraft,
  type PersistedDraft,
} from "./utils/draftStorage";

interface EditorSnapshot {
  clips: Clip[];
  transitions: TransitionSettings;
  audioOverlay: AudioOverlay | null;
  textOverlays: TextOverlay[];
  watermark: WatermarkOverlay;
  exportPreset: ExportPreset;
}

const INITIAL_SNAPSHOT: EditorSnapshot = {
  clips: [],
  transitions: DEFAULT_TRANSITIONS,
  audioOverlay: null,
  textOverlays: [],
  watermark: DEFAULT_WATERMARK,
  exportPreset: DEFAULT_EXPORT_PRESET,
};

function collectSnapshotUrls(snap: EditorSnapshot, out: Set<string>) {
  for (const clip of snap.clips) {
    if (clip.url) out.add(clip.url);
  }
  if (snap.audioOverlay?.url) out.add(snap.audioOverlay.url);
  if (snap.watermark.imageUrl) out.add(snap.watermark.imageUrl);
}

function collectHistoryUrls(h: HistoryState<EditorSnapshot>): Set<string> {
  const urls = new Set<string>();
  for (const s of h.past) collectSnapshotUrls(s, urls);
  collectSnapshotUrls(h.present, urls);
  for (const s of h.future) collectSnapshotUrls(s, urls);
  return urls;
}

export default function Home() {
  const {
    loaded,
    loading,
    load,
    progress,
    exporting,
    stage,
    error,
    clearError,
    cancelExport,
    exportProject,
  } = useFFmpeg();

  const [projectName, setProjectName] = useState("Untitled Project");
  const [history, setHistory] = useState<HistoryState<EditorSnapshot>>(() =>
    createHistory(INITIAL_SNAPSHOT)
  );
  const [activeClipId, setActiveClipId] = useState<string | null>(null);
  const [currentTime, setCurrentTime] = useState(0);
  const [exportMode, setExportMode] = useState<ExportMode>("copy");
  const [pendingDraft, setPendingDraft] = useState<PersistedDraft | null>(null);
  const [draftNotice, setDraftNotice] = useState<string | null>(null);

  const {
    clips,
    transitions,
    audioOverlay,
    textOverlays,
    watermark,
    exportPreset,
  } = history.present;

  const seekFnRef = useRef<((globalTime: number) => void) | null>(null);
  const projectGenRef = useRef(0);
  const ownedUrlsRef = useRef<Set<string>>(new Set());
  const hasHadClipsRef = useRef(false);
  const draftOpGenRef = useRef(0);

  // Check IndexedDB for an auto-saved draft on initial mount
  useEffect(() => {
    let active = true;
    loadDraft().then((draft) => {
      if (active && draft) {
        setPendingDraft(draft);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  // Debounced IndexedDB auto-save, coordinated clearing when project becomes empty, and failure/size-limit reporting
  useEffect(() => {
    const myOp = ++draftOpGenRef.current;

    if (clips.length === 0) {
      // Clear stored draft only if an existing project became empty (not on initial empty mount awaiting restore)
      if (hasHadClipsRef.current) {
        clearDraft()
          .catch(() => {})
          .finally(() => {
            if (draftOpGenRef.current === myOp) {
              setDraftNotice(null);
            }
          });
      }
      return;
    }

    hasHadClipsRef.current = true;
    const totalBytes = estimateDraftSizeBytes(clips, audioOverlay, watermark);
    if (totalBytes > MAX_DRAFT_BYTES) {
      clearDraft()
        .catch(() => {})
        .finally(() => {
          if (draftOpGenRef.current === myOp) {
            setDraftNotice(
              "Auto-save paused: project exceeds the 400 MB browser storage limit."
            );
          }
        });
      return;
    }

    const timer = window.setTimeout(async () => {
      if (draftOpGenRef.current !== myOp) return;
      const draft = serializeDraft({
        projectName,
        exportMode,
        exportPreset,
        transitions,
        clips,
        audioOverlay,
        textOverlays,
        watermark,
      });
      const saved = await saveDraft(draft).catch(() => false);
      if (draftOpGenRef.current !== myOp) return;
      if (saved) {
        setDraftNotice(null);
      } else {
        setDraftNotice(
          "Auto-save unavailable: could not persist draft to browser storage."
        );
      }
    }, 600);

    return () => window.clearTimeout(timer);
  }, [
    audioOverlay,
    clips,
    exportMode,
    exportPreset,
    projectName,
    textOverlays,
    transitions,
    watermark,
  ]);

  // History-aware blob URL garbage collection
  useEffect(() => {
    const referenced = collectHistoryUrls(history);
    for (const url of referenced) {
      if (url.startsWith("blob:")) {
        ownedUrlsRef.current.add(url);
      }
    }
    for (const url of Array.from(ownedUrlsRef.current)) {
      if (!referenced.has(url)) {
        URL.revokeObjectURL(url);
        ownedUrlsRef.current.delete(url);
      }
    }
  }, [history]);

  // Revoke all remaining owned blob URLs on unmount
  useEffect(() => {
    const owned = ownedUrlsRef.current;
    return () => {
      for (const url of owned) {
        URL.revokeObjectURL(url);
      }
      owned.clear();
    };
  }, []);

  const registerSeek = useCallback((fn: (globalTime: number) => void) => {
    seekFnRef.current = fn;
  }, []);

  const handleSeek = useCallback((globalTime: number) => {
    if (seekFnRef.current) {
      seekFnRef.current(globalTime);
    } else {
      setCurrentTime(globalTime);
    }
  }, []);

  // Push an editable state mutation onto the undo stack (skipping no-op updates)
  const commitEdit = useCallback(
    (updater: (prev: EditorSnapshot) => EditorSnapshot) => {
      setHistory((prev) => {
        const next = updater(prev.present);
        if (next === prev.present) return prev;
        return pushHistory(prev, next);
      });
    },
    []
  );

  // Start an atomic drag transaction: record pre-drag snapshot once and clear redo branch
  const handleBeginTransaction = useCallback(() => {
    setHistory((prev) => pushHistory(prev, prev.present));
  }, []);

  // Update present state without pushing a new history entry (used during active drag gestures)
  const updatePresentSilently = useCallback(
    (updater: (prev: EditorSnapshot) => EditorSnapshot) => {
      setHistory((prev) => ({
        ...prev,
        present: updater(prev.present),
      }));
    },
    []
  );

  // Propagate async thumbnail/waveform analysis across past, present, and future snapshots
  const enrichClipAcrossHistory = useCallback(
    (clipId: string, patch: Partial<Pick<Clip, "thumbnails" | "waveform">>) => {
      const applyToSnap = (snap: EditorSnapshot): EditorSnapshot => {
        if (!snap.clips.some((c) => c.id === clipId)) return snap;
        return {
          ...snap,
          clips: snap.clips.map((c) =>
            c.id === clipId ? { ...c, ...patch } : c
          ),
        };
      };
      setHistory((prev) => ({
        past: prev.past.map(applyToSnap),
        present: applyToSnap(prev.present),
        future: prev.future.map(applyToSnap),
      }));
    },
    []
  );

  const handleRestoreDraft = useCallback(() => {
    if (!pendingDraft) return;
    const myGen = ++projectGenRef.current;

    const restoredClips: Clip[] = pendingDraft.clips.map((pc) => {
      const file = new File([pc.file], pc.name, {
        type: pc.type || "video/mp4",
      });
      const url = URL.createObjectURL(file);
      return {
        id: pc.id,
        file,
        url,
        name: pc.name,
        duration: pc.duration,
        width: pc.width,
        height: pc.height,
        cuts: pc.cuts,
        removedSegments: pc.removedSegments,
        thumbnails: [],
        waveform: [],
        adjustments: { ...DEFAULT_CLIP_ADJUSTMENTS, ...pc.adjustments },
      };
    });

    const restoredAudio: AudioOverlay | null = pendingDraft.audioOverlay
      ? (() => {
          const pa = pendingDraft.audioOverlay;
          const file = new File([pa.file], pa.name, {
            type: pa.type || "audio/mpeg",
          });
          return {
            file,
            name: pa.name,
            url: URL.createObjectURL(file),
            volume: pa.volume,
            ducking: pa.ducking,
            duckAmount: pa.duckAmount,
            startTime: pa.startTime,
            endTime: pa.endTime,
          };
        })()
      : null;

    const restoredWatermark: WatermarkOverlay = (() => {
      const pw = pendingDraft.watermark;
      if (pw.imageFile) {
        const imgFile = new File(
          [pw.imageFile],
          pw.imageName || "watermark.png",
          { type: pw.imageType || "image/png" }
        );
        return {
          enabled: pw.enabled,
          text: pw.text,
          imageFile: imgFile,
          imageUrl: URL.createObjectURL(imgFile),
          position: pw.position,
          opacity: pw.opacity,
        };
      }
      return {
        enabled: pw.enabled,
        text: pw.text,
        imageFile: null,
        imageUrl: null,
        position: pw.position,
        opacity: pw.opacity,
      };
    })();

    setProjectName(pendingDraft.projectName || "Untitled Project");
    setExportMode(pendingDraft.exportMode || "copy");
    setHistory(
      createHistory({
        clips: restoredClips,
        transitions: { ...DEFAULT_TRANSITIONS, ...pendingDraft.transitions },
        audioOverlay: restoredAudio,
        textOverlays: pendingDraft.textOverlays || [],
        watermark: restoredWatermark,
        exportPreset: {
          ...DEFAULT_EXPORT_PRESET,
          ...pendingDraft.exportPreset,
        },
      })
    );
    setActiveClipId(restoredClips[0]?.id ?? null);
    setCurrentTime(0);
    setPendingDraft(null);

    for (const clip of restoredClips) {
      extractThumbnails(clip.url, clip.duration, 10).then((thumbs) => {
        if (projectGenRef.current !== myGen || thumbs.length === 0) return;
        enrichClipAcrossHistory(clip.id, { thumbnails: thumbs });
      });
      extractWaveform(clip.file, 80).then((waveform) => {
        if (projectGenRef.current !== myGen || waveform.length === 0) return;
        enrichClipAcrossHistory(clip.id, { waveform });
      });
    }
  }, [enrichClipAcrossHistory, pendingDraft]);

  const handleDiscardDraft = useCallback(() => {
    setPendingDraft(null);
    clearDraft().catch(() => {});
  }, []);

  const handleUndo = useCallback(() => {
    setHistory((prev) => undoHistory(prev));
  }, []);

  const handleRedo = useCallback(() => {
    setHistory((prev) => redoHistory(prev));
  }, []);

  // Global Undo (Ctrl/Cmd+Z) and Redo (Ctrl/Cmd+Y, Ctrl/Cmd+Shift+Z) shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (target) {
        const tag = target.tagName;
        if (
          tag === "INPUT" ||
          tag === "TEXTAREA" ||
          tag === "SELECT" ||
          target.isContentEditable
        ) {
          return;
        }
      }

      const key = e.key.toLowerCase();
      if (key === "z" && !e.shiftKey) {
        e.preventDefault();
        handleUndo();
      } else if (key === "y" || (key === "z" && e.shiftKey)) {
        e.preventDefault();
        handleRedo();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleRedo, handleUndo]);

  const ingestFiles = useCallback(
    async (files: File[], replaceExisting: boolean) => {
      const validFiles = files.filter((f) => f.type.startsWith("video/"));
      if (validFiles.length === 0) return;

      if (replaceExisting) {
        projectGenRef.current += 1;
      }
      const myGen = projectGenRef.current;

      const createdClips: Clip[] = [];
      for (const file of validFiles) {
        const url = URL.createObjectURL(file);
        let meta = { duration: 0, width: 0, height: 0 };
        try {
          meta = await getVideoMetadata(url);
        } catch {
          // Keep zero defaults if metadata fails
        }

        if (projectGenRef.current !== myGen) {
          URL.revokeObjectURL(url);
          createdClips.forEach((c) => URL.revokeObjectURL(c.url));
          return;
        }

        const id = `clip-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        createdClips.push({
          id,
          file,
          url,
          name: file.name,
          duration: meta.duration,
          width: meta.width,
          height: meta.height,
          cuts: [],
          removedSegments: [],
          thumbnails: [],
          waveform: [],
          adjustments: { ...DEFAULT_CLIP_ADJUSTMENTS },
        });
      }

      if (projectGenRef.current !== myGen) {
        createdClips.forEach((c) => URL.revokeObjectURL(c.url));
        return;
      }

      setPendingDraft(null);

      if (replaceExisting) {
        setHistory(
          createHistory({
            ...INITIAL_SNAPSHOT,
            clips: createdClips,
          })
        );
        setCurrentTime(0);
        setActiveClipId(createdClips[0]?.id ?? null);
        if (createdClips[0]) {
          const baseName = createdClips[0].name.replace(/\.[^.]+$/, "");
          setProjectName(baseName || "Untitled Project");
        }
      } else {
        commitEdit((prev) => ({
          ...prev,
          clips: [...prev.clips, ...createdClips],
        }));
        setActiveClipId((prev) => prev ?? createdClips[0]?.id ?? null);
      }

      for (const clip of createdClips) {
        extractThumbnails(clip.url, clip.duration, 10).then((thumbs) => {
          if (projectGenRef.current !== myGen || thumbs.length === 0) return;
          enrichClipAcrossHistory(clip.id, { thumbnails: thumbs });
        });
        extractWaveform(clip.file, 80).then((waveform) => {
          if (projectGenRef.current !== myGen || waveform.length === 0) return;
          enrichClipAcrossHistory(clip.id, { waveform });
        });
      }
    },
    [commitEdit, enrichClipAcrossHistory]
  );

  const handleDropZoneSelect = useCallback(
    (files: File[]) => {
      ingestFiles(files, true);
    },
    [ingestFiles]
  );

  const handleAddClips = useCallback(
    (fileList: FileList) => {
      ingestFiles(Array.from(fileList), false);
    },
    [ingestFiles]
  );

  const handleReplaceClip = useCallback(
    (fileList: FileList) => {
      ingestFiles(Array.from(fileList), true);
    },
    [ingestFiles]
  );

  const handleUpdateClipCuts = useCallback(
    (
      clipId: string,
      cuts: number[],
      removedSegments: number[],
      commit = true
    ) => {
      const updater = (prev: EditorSnapshot): EditorSnapshot => ({
        ...prev,
        clips: prev.clips.map((c) =>
          c.id === clipId ? { ...c, cuts, removedSegments } : c
        ),
      });
      if (commit) {
        commitEdit(updater);
      } else {
        updatePresentSilently(updater);
      }
    },
    [commitEdit, updatePresentSilently]
  );

  const handleClipAdjustmentsChange = useCallback(
    (clipId: string, adjustments: ClipAdjustments) => {
      commitEdit((prev) => ({
        ...prev,
        clips: prev.clips.map((c) =>
          c.id === clipId ? { ...c, adjustments } : c
        ),
      }));
    },
    [commitEdit]
  );

  const handleMoveClip = useCallback(
    (clipId: string, direction: -1 | 1) => {
      commitEdit((prev) => {
        const idx = prev.clips.findIndex((c) => c.id === clipId);
        const target = idx + direction;
        if (idx < 0 || target < 0 || target >= prev.clips.length) return prev;
        const copy = [...prev.clips];
        const [moved] = copy.splice(idx, 1);
        copy.splice(target, 0, moved);
        return { ...prev, clips: copy };
      });
    },
    [commitEdit]
  );

  const handleRemoveClip = useCallback(
    (clipId: string) => {
      commitEdit((prev) => ({
        ...prev,
        clips: prev.clips.filter((c) => c.id !== clipId),
      }));
      setActiveClipId((prev) => (prev === clipId ? null : prev));
      handleSeek(0);
    },
    [commitEdit, handleSeek]
  );

  const handleTransitionsChange = useCallback(
    (next: TransitionSettings) => {
      commitEdit((prev) => ({ ...prev, transitions: next }));
    },
    [commitEdit]
  );

  const handleAudioOverlayChange = useCallback(
    (next: AudioOverlay | null) => {
      commitEdit((prev) => ({ ...prev, audioOverlay: next }));
    },
    [commitEdit]
  );

  const handleAudioOverlayTimingChange = useCallback(
    (startTime: number, endTime: number | null, commit = false) => {
      const updater = (prev: EditorSnapshot): EditorSnapshot => {
        if (!prev.audioOverlay) return prev;
        if (
          prev.audioOverlay.startTime === startTime &&
          prev.audioOverlay.endTime === endTime
        ) {
          return prev;
        }
        return {
          ...prev,
          audioOverlay: { ...prev.audioOverlay, startTime, endTime },
        };
      };
      if (commit) {
        commitEdit(updater);
      } else {
        updatePresentSilently(updater);
      }
    },
    [commitEdit, updatePresentSilently]
  );

  const handleTextOverlaysChange = useCallback(
    (next: TextOverlay[]) => {
      commitEdit((prev) => ({ ...prev, textOverlays: next }));
    },
    [commitEdit]
  );

  const handleTextOverlayTimingChange = useCallback(
    (id: string, startTime: number, endTime: number, commit = false) => {
      const updater = (prev: EditorSnapshot): EditorSnapshot => ({
        ...prev,
        textOverlays: prev.textOverlays.map((c) =>
          c.id === id ? { ...c, startTime, endTime } : c
        ),
      });
      if (commit) {
        commitEdit(updater);
      } else {
        updatePresentSilently(updater);
      }
    },
    [commitEdit, updatePresentSilently]
  );

  const handleWatermarkChange = useCallback(
    (next: WatermarkOverlay) => {
      commitEdit((prev) => ({ ...prev, watermark: next }));
    },
    [commitEdit]
  );

  const handleExportPresetChange = useCallback(
    (next: ExportPreset) => {
      commitEdit((prev) => ({ ...prev, exportPreset: next }));
    },
    [commitEdit]
  );

  const totalDuration = useMemo(
    () => clips.reduce((acc, c) => acc + c.duration, 0),
    [clips]
  );

  const exportOptions = useMemo(
    () => ({
      mode: exportMode,
      preset: exportPreset,
      transitions,
      audioOverlay,
      textOverlays,
      watermark,
    }),
    [exportMode, exportPreset, transitions, audioOverlay, textOverlays, watermark]
  );

  const autoReencode = useMemo(
    () => needsReencodeForExport(clips, exportOptions) && exportMode === "copy",
    [clips, exportMode, exportOptions]
  );

  const keptExportSegments: ClipExportSegment[] = useMemo(() => {
    const result: ClipExportSegment[] = [];
    let globalCursor = 0;
    for (const clip of clips) {
      const segs = getSegments(clip.duration, clip.cuts, clip.removedSegments);
      for (const s of segs) {
        if (s.kept) {
          result.push({
            clip,
            start: s.start,
            end: s.end,
            globalStart: globalCursor + s.start,
            globalEnd: globalCursor + s.end,
          });
        }
      }
      globalCursor += clip.duration;
    }
    return result;
  }, [clips]);

  const totalCutCount = useMemo(
    () => clips.reduce((acc, c) => acc + c.cuts.length, 0),
    [clips]
  );

  const outputDuration = useMemo(
    () =>
      keptExportSegments.reduce((acc, s) => {
        const speed = Math.max(0.5, Math.min(2, s.clip.adjustments.speed));
        return acc + (s.end - s.start) / speed;
      }, 0),
    [keptExportSegments]
  );

  const activeClip = useMemo(
    () => clips.find((c) => c.id === activeClipId) ?? clips[0] ?? null,
    [activeClipId, clips]
  );

  const handleExport = useCallback(async () => {
    if (clips.length === 0 || keptExportSegments.length === 0) return;

    if (!loaded) {
      const ok = await load();
      if (!ok) return;
    }

    const blob = await exportProject(keptExportSegments, exportOptions);
    if (!blob) return;

    const { ext } = getExportFileMeta(exportPreset.format);
    const safeName =
      projectName
        .trim()
        .replace(/[^a-zA-Z0-9_-]+/g, "_")
        .replace(/^_+|_+$/g, "") || "quickcut_export";

    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${safeName}.${ext}`;
    a.click();
    URL.revokeObjectURL(url);
  }, [
    clips.length,
    exportOptions,
    exportPreset.format,
    exportProject,
    keptExportSegments,
    load,
    loaded,
    projectName,
  ]);

  return (
    <div className="h-full flex flex-col bg-background">
      <TopBar
        projectName={projectName}
        onProjectNameChange={setProjectName}
        onExport={handleExport}
        onCancelExport={cancelExport}
        onAddClips={handleAddClips}
        onReplaceClip={handleReplaceClip}
        canUndo={canUndo(history)}
        canRedo={canRedo(history)}
        onUndo={handleUndo}
        onRedo={handleRedo}
        exporting={exporting}
        loading={loading}
        progress={loading ? 0 : progress}
        stage={stage}
        hasVideo={clips.length > 0}
        exportMode={exportMode}
        onExportModeChange={setExportMode}
        autoReencode={autoReencode}
        error={error}
        onClearError={clearError}
      />

      {/* Auto-saved draft restore banner */}
      {clips.length === 0 && pendingDraft && (
        <div
          role="status"
          className="px-4 py-2 bg-accent/10 border-b border-accent/25 flex items-center justify-between gap-3 text-xs shrink-0"
        >
          <div className="flex items-center gap-2 min-w-0">
            <History size={14} className="text-accent shrink-0" />
            <span className="truncate">
              Unsaved draft found:{" "}
              <strong className="font-semibold">
                {pendingDraft.projectName}
              </strong>{" "}
              ({pendingDraft.clips.length}{" "}
              {pendingDraft.clips.length === 1 ? "clip" : "clips"})
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={handleRestoreDraft}
              className="px-2.5 py-1 rounded bg-accent text-white font-medium hover:bg-accent-hover transition-colors"
            >
              Restore Draft
            </button>
            <button
              onClick={handleDiscardDraft}
              className="flex items-center gap-1 px-2 py-1 rounded bg-surface-alt hover:bg-border text-muted hover:text-foreground transition-colors"
              title="Discard saved draft"
            >
              <Trash2 size={12} />
              <span>Discard</span>
            </button>
          </div>
        </div>
      )}

      {/* Auto-save warning / disabled notice */}
      {draftNotice && (
        <div
          role="status"
          className="px-4 py-1.5 bg-amber-500/15 border-b border-amber-500/30 text-amber-500 text-xs flex items-center justify-between gap-2 shrink-0"
        >
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle size={14} className="shrink-0" />
            <span className="truncate">{draftNotice}</span>
          </div>
          <button
            onClick={() => setDraftNotice(null)}
            className="p-0.5 rounded hover:bg-amber-500/20 transition-colors shrink-0"
            aria-label="Dismiss auto-save notice"
          >
            <X size={14} />
          </button>
        </div>
      )}

      <div className="flex flex-1 min-h-0">
        <div className="flex-1 flex flex-col p-3 gap-3 min-w-0 min-h-0">
          {clips.length > 0 ? (
            <VideoPreview
              clips={clips}
              currentTime={currentTime}
              totalDuration={totalDuration}
              onTimeUpdate={setCurrentTime}
              onRegisterSeek={registerSeek}
              transitions={transitions}
              audioOverlay={audioOverlay}
              textOverlays={textOverlays}
              watermark={watermark}
            />
          ) : (
            <DropZone onFilesSelect={handleDropZoneSelect} />
          )}
        </div>

        <ClipProperties
          clips={clips}
          activeClip={activeClip}
          totalDuration={totalDuration}
          cutCount={totalCutCount}
          keptSegmentCount={keptExportSegments.length}
          outputDuration={outputDuration}
          currentTime={currentTime}
          exportMode={exportMode}
          autoReencode={autoReencode}
          exportPreset={exportPreset}
          onExportPresetChange={handleExportPresetChange}
          onClipAdjustmentsChange={handleClipAdjustmentsChange}
          transitions={transitions}
          onTransitionsChange={handleTransitionsChange}
          audioOverlay={audioOverlay}
          onAudioOverlayChange={handleAudioOverlayChange}
          textOverlays={textOverlays}
          onTextOverlaysChange={handleTextOverlaysChange}
          watermark={watermark}
          onWatermarkChange={handleWatermarkChange}
        />
      </div>

      <Timeline
        clips={clips}
        activeClipId={activeClip?.id ?? null}
        onSelectClip={setActiveClipId}
        totalDuration={totalDuration}
        currentTime={currentTime}
        onBeginTransaction={handleBeginTransaction}
        onUpdateClipCuts={handleUpdateClipCuts}
        onMoveClip={handleMoveClip}
        onRemoveClip={handleRemoveClip}
        onSeek={handleSeek}
        audioOverlay={audioOverlay}
        onAudioOverlayTimingChange={handleAudioOverlayTimingChange}
        textOverlays={textOverlays}
        onTextOverlayTimingChange={handleTextOverlayTimingChange}
      />
    </div>
  );
}
