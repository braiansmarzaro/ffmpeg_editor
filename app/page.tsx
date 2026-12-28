"use client";

import { useState, useCallback, useRef, useMemo } from "react";
import TopBar from "./components/TopBar";
import VideoPreview from "./components/VideoPreview";
import Timeline from "./components/Timeline";
import ClipProperties from "./components/ClipProperties";
import DropZone from "./components/DropZone";
import { useFFmpeg } from "./hooks/useFFmpeg";
import {
  DEFAULT_TRANSITIONS,
  DEFAULT_WATERMARK,
  getSegments,
  hasActiveEffects,
  type AudioOverlay,
  type Clip,
  type ClipExportSegment,
  type ExportMode,
  type TextOverlay,
  type TransitionSettings,
  type WatermarkOverlay,
} from "./types/editor";
import {
  extractThumbnails,
  extractWaveform,
  getVideoMetadata,
} from "./utils/mediaAnalysis";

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
    exportProject,
  } = useFFmpeg();

  const [projectName, setProjectName] = useState("Untitled Project");
  const [clips, setClips] = useState<Clip[]>([]);
  const [activeClipId, setActiveClipId] = useState<string | null>(null);
  const [currentTime, setCurrentTime] = useState(0);
  const [exportMode, setExportMode] = useState<ExportMode>("copy");

  // Phase 2 effects state
  const [transitions, setTransitions] =
    useState<TransitionSettings>(DEFAULT_TRANSITIONS);
  const [audioOverlay, setAudioOverlay] = useState<AudioOverlay | null>(null);
  const [textOverlays, setTextOverlays] = useState<TextOverlay[]>([]);
  const [watermark, setWatermark] =
    useState<WatermarkOverlay>(DEFAULT_WATERMARK);

  const seekFnRef = useRef<((globalTime: number) => void) | null>(null);
  // Generation counter to discard stale async file ingestions when a newer replacement starts
  const projectGenRef = useRef(0);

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

  const resetProjectEffects = useCallback(() => {
    setTransitions(DEFAULT_TRANSITIONS);
    setAudioOverlay((prev) => {
      if (prev?.url) URL.revokeObjectURL(prev.url);
      return null;
    });
    setTextOverlays([]);
    setWatermark((prev) => {
      if (prev.imageUrl) URL.revokeObjectURL(prev.imageUrl);
      return DEFAULT_WATERMARK;
    });
  }, []);

  // Build Clip objects with metadata, then asynchronously enrich thumbnails & waveforms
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

        // Discard and revoke immediately if a newer project replacement happened while awaiting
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
        });
      }

      if (projectGenRef.current !== myGen) {
        createdClips.forEach((c) => URL.revokeObjectURL(c.url));
        return;
      }

      if (replaceExisting) {
        resetProjectEffects();
        setClips((prev) => {
          prev.forEach((c) => URL.revokeObjectURL(c.url));
          return createdClips;
        });
        setCurrentTime(0);
        setActiveClipId(createdClips[0]?.id ?? null);
        if (createdClips[0]) {
          const baseName = createdClips[0].name.replace(/\.[^.]+$/, "");
          setProjectName(baseName || "Untitled Project");
        }
      } else {
        setClips((prev) => {
          const next = [...prev, ...createdClips];
          if (prev.length === 0 && createdClips[0]) {
            const baseName = createdClips[0].name.replace(/\.[^.]+$/, "");
            setProjectName(baseName || "Untitled Project");
          }
          return next;
        });
        setActiveClipId((prev) => prev ?? createdClips[0]?.id ?? null);
      }

      // Extract thumbnails & audio waveforms in the background so UI stays instant
      for (const clip of createdClips) {
        extractThumbnails(clip.url, clip.duration, 10).then((thumbs) => {
          if (projectGenRef.current !== myGen || thumbs.length === 0) return;
          setClips((prev) =>
            prev.map((c) =>
              c.id === clip.id ? { ...c, thumbnails: thumbs } : c
            )
          );
        });
        extractWaveform(clip.file, 80).then((waveform) => {
          if (projectGenRef.current !== myGen || waveform.length === 0) return;
          setClips((prev) =>
            prev.map((c) => (c.id === clip.id ? { ...c, waveform } : c))
          );
        });
      }
    },
    [resetProjectEffects]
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
    (clipId: string, cuts: number[], removedSegments: number[]) => {
      setClips((prev) =>
        prev.map((c) =>
          c.id === clipId ? { ...c, cuts, removedSegments } : c
        )
      );
    },
    []
  );

  const handleMoveClip = useCallback((clipId: string, direction: -1 | 1) => {
    setClips((prev) => {
      const idx = prev.findIndex((c) => c.id === clipId);
      const target = idx + direction;
      if (idx < 0 || target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      const [moved] = copy.splice(idx, 1);
      copy.splice(target, 0, moved);
      return copy;
    });
  }, []);

  const handleRemoveClip = useCallback(
    (clipId: string) => {
      setClips((prev) => {
        const target = prev.find((c) => c.id === clipId);
        if (target) URL.revokeObjectURL(target.url);
        return prev.filter((c) => c.id !== clipId);
      });
      setActiveClipId((prev) => (prev === clipId ? null : prev));
      handleSeek(0);
    },
    [handleSeek]
  );

  const totalDuration = useMemo(
    () => clips.reduce((acc, c) => acc + c.duration, 0),
    [clips]
  );

  const exportOptions = useMemo(
    () => ({
      mode: exportMode,
      transitions,
      audioOverlay,
      textOverlays,
      watermark,
    }),
    [exportMode, transitions, audioOverlay, textOverlays, watermark]
  );

  const autoReencode = useMemo(
    () => hasActiveEffects(exportOptions),
    [exportOptions]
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
    () => keptExportSegments.reduce((acc, s) => acc + (s.end - s.start), 0),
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

    const safeName =
      projectName
        .trim()
        .replace(/[^a-zA-Z0-9_-]+/g, "_")
        .replace(/^_+|_+$/g, "") || "quickcut_export";

    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${safeName}.mp4`;
    a.click();
    URL.revokeObjectURL(url);
  }, [
    clips.length,
    exportOptions,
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
        onAddClips={handleAddClips}
        onReplaceClip={handleReplaceClip}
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

      <div className="flex flex-1 min-h-0">
        {/* Main preview / dropzone */}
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

        {/* Right sidebar inspector */}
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
          transitions={transitions}
          onTransitionsChange={setTransitions}
          audioOverlay={audioOverlay}
          onAudioOverlayChange={setAudioOverlay}
          textOverlays={textOverlays}
          onTextOverlaysChange={setTextOverlays}
          watermark={watermark}
          onWatermarkChange={setWatermark}
        />
      </div>

      {/* Bottom timeline */}
      <Timeline
        clips={clips}
        activeClipId={activeClip?.id ?? null}
        onSelectClip={setActiveClipId}
        totalDuration={totalDuration}
        currentTime={currentTime}
        onUpdateClipCuts={handleUpdateClipCuts}
        onMoveClip={handleMoveClip}
        onRemoveClip={handleRemoveClip}
        onSeek={handleSeek}
        audioOverlay={audioOverlay}
        textOverlays={textOverlays}
      />
    </div>
  );
}
