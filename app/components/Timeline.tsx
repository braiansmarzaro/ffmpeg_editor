"use client";

import { useCallback, useRef, useState, useEffect, useMemo } from "react";
import {
  Scissors,
  Trash2,
  RotateCcw,
  ArrowLeftToLine,
  ArrowRightToLine,
  ZoomIn,
  ZoomOut,
  ChevronLeft,
  ChevronRight,
  X,
  Music,
  Type,
  Crosshair,
} from "lucide-react";
import {
  getSegments,
  type AudioOverlay,
  type Clip,
  type TextOverlay,
} from "../types/editor";
import { formatTimeMs, parseTimeMs } from "../utils/mediaAnalysis";

interface TimelineProps {
  clips: Clip[];
  activeClipId: string | null;
  onSelectClip: (clipId: string) => void;
  totalDuration: number;
  currentTime: number;
  onBeginTransaction: () => void;
  onUpdateClipCuts: (
    clipId: string,
    cuts: number[],
    removedSegments: number[],
    commit?: boolean
  ) => void;
  onMoveClip: (clipId: string, direction: -1 | 1) => void;
  onRemoveClip: (clipId: string) => void;
  onSeek: (globalTime: number) => void;
  audioOverlay: AudioOverlay | null;
  onAudioOverlayTimingChange: (
    startTime: number,
    endTime: number | null,
    commit?: boolean
  ) => void;
  textOverlays: TextOverlay[];
  onTextOverlayTimingChange: (
    id: string,
    startTime: number,
    endTime: number,
    commit?: boolean
  ) => void;
}

interface ClipSpan {
  clip: Clip;
  globalStart: number;
  globalEnd: number;
}

type DragState =
  | { type: "playhead" }
  | { type: "cut"; clipId: string; cutIndex: number }
  | {
      type: "caption";
      id: string;
      edge: "move" | "start" | "end";
      originX: number;
      origStart: number;
      origEnd: number;
    }
  | {
      type: "audio";
      edge: "move" | "start" | "end";
      originX: number;
      origStart: number;
      origEnd: number;
    };

export default function Timeline({
  clips,
  activeClipId,
  onSelectClip,
  totalDuration,
  currentTime,
  onBeginTransaction,
  onUpdateClipCuts,
  onMoveClip,
  onRemoveClip,
  onSeek,
  audioOverlay,
  onAudioOverlayTimingChange,
  textOverlays,
  onTextOverlayTimingChange,
}: TimelineProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const dragCommittedRef = useRef(false);
  const [dragging, setDragging] = useState<DragState | null>(null);
  const [bladeMode, setBladeMode] = useState(false);
  const [bladePreview, setBladePreview] = useState<number | null>(null);
  const [zoom, setZoom] = useState(1);

  // Precision millisecond inputs
  const [precisionTimeInput, setPrecisionTimeInput] = useState("");
  const [precisionEndInput, setPrecisionEndInput] = useState("");
  const [precisionError, setPrecisionError] = useState<string | null>(null);

  const clipSpans: ClipSpan[] = useMemo(() => {
    const spans: ClipSpan[] = [];
    let cursor = 0;
    for (const clip of clips) {
      const start = cursor;
      const end = cursor + clip.duration;
      cursor = end;
      spans.push({ clip, globalStart: start, globalEnd: end });
    }
    return spans;
  }, [clips]);

  const findSpanAtTime = useCallback(
    (globalTime: number): ClipSpan | null => {
      if (clipSpans.length === 0) return null;
      for (let i = 0; i < clipSpans.length; i++) {
        const span = clipSpans[i];
        if (
          globalTime >= span.globalStart &&
          (globalTime < span.globalEnd || i === clipSpans.length - 1)
        ) {
          return span;
        }
      }
      return clipSpans[0];
    },
    [clipSpans]
  );

  const clamp = (val: number, min: number, max: number) =>
    Math.min(Math.max(val, min), max);

  const getTimeFromX = useCallback(
    (clientX: number) => {
      const track = trackRef.current;
      if (!track || totalDuration === 0) return 0;
      const rect = track.getBoundingClientRect();
      const ratio = clamp((clientX - rect.left) / rect.width, 0, 1);
      return ratio * totalDuration;
    },
    [totalDuration]
  );

  const getDeltaTimeFromPx = useCallback(
    (deltaPx: number) => {
      const track = trackRef.current;
      if (!track || totalDuration === 0) return 0;
      const rect = track.getBoundingClientRect();
      if (rect.width <= 0) return 0;
      return (deltaPx / rect.width) * totalDuration;
    },
    [totalDuration]
  );

  const addCutAtGlobalTime = useCallback(
    (globalTime: number) => {
      const span = findSpanAtTime(globalTime);
      if (!span) return;
      const localTime = globalTime - span.globalStart;
      const { clip } = span;
      const MIN_SEGMENT = 0.1;
      const allBoundaries = [0, ...clip.cuts, clip.duration];
      if (allBoundaries.some((b) => Math.abs(b - localTime) < MIN_SEGMENT)) {
        return;
      }

      const newCuts = [...clip.cuts, localTime].sort((a, b) => a - b);
      const insertIdx = newCuts.indexOf(localTime);
      const newRemoved = new Set<number>();
      for (const oldIdx of clip.removedSegments) {
        if (oldIdx < insertIdx) {
          newRemoved.add(oldIdx);
        } else if (oldIdx === insertIdx) {
          newRemoved.add(oldIdx);
          newRemoved.add(oldIdx + 1);
        } else {
          newRemoved.add(oldIdx + 1);
        }
      }
      onUpdateClipCuts(clip.id, newCuts, Array.from(newRemoved));
    },
    [findSpanAtTime, onUpdateClipCuts]
  );

  const cutAtPlayhead = useCallback(() => {
    if (totalDuration === 0) return;
    addCutAtGlobalTime(currentTime);
  }, [addCutAtGlobalTime, currentTime, totalDuration]);

  const applyPrecisionInput = useCallback(() => {
    setPrecisionError(null);
    const startVal = parseTimeMs(precisionTimeInput);
    if (startVal === null) {
      setPrecisionError("Use MM:SS.mmm or seconds");
      return;
    }

    const endText = precisionEndInput.trim();
    if (!endText) {
      if (startVal < 0 || startVal > totalDuration) {
        setPrecisionError("Time out of range");
        return;
      }
      onSeek(startVal);
      addCutAtGlobalTime(startVal);
      return;
    }

    const endVal = parseTimeMs(endText);
    if (endVal === null || endVal <= startVal + 0.1 || endVal > totalDuration) {
      setPrecisionError("End must be > Start and within duration");
      return;
    }

    const span = findSpanAtTime(startVal);
    if (!span) return;
    if (endVal > span.globalEnd + 0.0005) {
      setPrecisionError("Range must stay within a single clip");
      return;
    }

    const EPS = 0.0005;
    const localStart = clamp(startVal - span.globalStart, 0, span.clip.duration);
    const localEnd = clamp(endVal - span.globalStart, 0, span.clip.duration);
    if (localEnd - localStart < 0.1) {
      setPrecisionError("Range too short (min 0.1s)");
      return;
    }

    const newCuts: number[] = [];
    const newRemoved: number[] = [];
    if (localStart > EPS) {
      newCuts.push(localStart);
      newRemoved.push(0);
    }
    if (localEnd < span.clip.duration - EPS) {
      newCuts.push(localEnd);
      newRemoved.push(newCuts.length);
    }
    onUpdateClipCuts(span.clip.id, newCuts, newRemoved);
    onSeek(startVal);
  }, [
    addCutAtGlobalTime,
    findSpanAtTime,
    onSeek,
    onUpdateClipCuts,
    precisionEndInput,
    precisionTimeInput,
    totalDuration,
  ]);

  const activeSpan = useMemo(
    () =>
      clipSpans.find((s) => s.clip.id === activeClipId) ??
      findSpanAtTime(currentTime),
    [activeClipId, clipSpans, currentTime, findSpanAtTime]
  );

  const trimBefore = useCallback(() => {
    const span = findSpanAtTime(currentTime);
    if (!span || span.clip.cuts.length === 0) return;
    const localTime = currentTime - span.globalStart;
    const segs = getSegments(
      span.clip.duration,
      span.clip.cuts,
      span.clip.removedSegments
    );
    const newRemoved = new Set(span.clip.removedSegments);
    const keptCount = segs.filter((s) => s.kept).length;
    let wouldRemove = 0;
    for (let i = 0; i < segs.length; i++) {
      if (segs[i].end <= localTime + 0.01 && !newRemoved.has(i)) {
        wouldRemove++;
      }
    }
    if (keptCount - wouldRemove < 1) return;
    for (let i = 0; i < segs.length; i++) {
      if (segs[i].end <= localTime + 0.01) {
        newRemoved.add(i);
      }
    }
    onUpdateClipCuts(span.clip.id, span.clip.cuts, Array.from(newRemoved));
  }, [currentTime, findSpanAtTime, onUpdateClipCuts]);

  const trimAfter = useCallback(() => {
    const span = findSpanAtTime(currentTime);
    if (!span || span.clip.cuts.length === 0) return;
    const localTime = currentTime - span.globalStart;
    const segs = getSegments(
      span.clip.duration,
      span.clip.cuts,
      span.clip.removedSegments
    );
    const newRemoved = new Set(span.clip.removedSegments);
    const keptCount = segs.filter((s) => s.kept).length;
    let wouldRemove = 0;
    for (let i = 0; i < segs.length; i++) {
      if (segs[i].start >= localTime - 0.01 && !newRemoved.has(i)) {
        wouldRemove++;
      }
    }
    if (keptCount - wouldRemove < 1) return;
    for (let i = 0; i < segs.length; i++) {
      if (segs[i].start >= localTime - 0.01) {
        newRemoved.add(i);
      }
    }
    onUpdateClipCuts(span.clip.id, span.clip.cuts, Array.from(newRemoved));
  }, [currentTime, findSpanAtTime, onUpdateClipCuts]);

  const toggleSegment = useCallback(
    (clip: Clip, segIndex: number) => {
      const segs = getSegments(clip.duration, clip.cuts, clip.removedSegments);
      const newRemoved = new Set(clip.removedSegments);
      if (newRemoved.has(segIndex)) {
        newRemoved.delete(segIndex);
      } else {
        const keptCount = segs.filter((s) => s.kept).length;
        if (keptCount <= 1) return;
        newRemoved.add(segIndex);
      }
      onUpdateClipCuts(clip.id, clip.cuts, Array.from(newRemoved));
    },
    [onUpdateClipCuts]
  );

  const removeCut = useCallback(
    (clip: Clip, cutIndex: number) => {
      const newCuts = clip.cuts.filter((_, i) => i !== cutIndex);
      const removedSet = new Set(clip.removedSegments);
      const newRemoved = new Set<number>();
      for (const oldIdx of removedSet) {
        if (oldIdx <= cutIndex) {
          newRemoved.add(oldIdx);
        } else if (oldIdx === cutIndex + 1) {
          if (removedSet.has(cutIndex)) {
            newRemoved.add(cutIndex);
          }
        } else {
          newRemoved.add(oldIdx - 1);
        }
      }
      onUpdateClipCuts(clip.id, newCuts, Array.from(newRemoved));
    },
    [onUpdateClipCuts]
  );

  const clearAllCuts = useCallback(() => {
    for (const clip of clips) {
      if (clip.cuts.length > 0 || clip.removedSegments.length > 0) {
        onUpdateClipCuts(clip.id, [], []);
      }
    }
  }, [clips, onUpdateClipCuts]);

  const handleTrackClick = useCallback(
    (e: React.MouseEvent) => {
      if (dragging) return;
      const globalTime = getTimeFromX(e.clientX);
      if (bladeMode) {
        addCutAtGlobalTime(globalTime);
        return;
      }
      onSeek(globalTime);
    },
    [addCutAtGlobalTime, bladeMode, dragging, getTimeFromX, onSeek]
  );

  const handleTrackMouseMove = useCallback(
    (e: React.MouseEvent) => {
      if (bladeMode && !dragging) {
        setBladePreview(getTimeFromX(e.clientX));
      }
    },
    [bladeMode, dragging, getTimeFromX]
  );

  const handleTrackMouseLeave = useCallback(() => {
    setBladePreview(null);
  }, []);

  // Drag handling for playhead, cut markers, caption bars, and audio overlay bar
  useEffect(() => {
    if (!dragging) {
      dragCommittedRef.current = false;
      return;
    }

    const ensureTransaction = () => {
      if (!dragCommittedRef.current) {
        dragCommittedRef.current = true;
        onBeginTransaction();
      }
    };

    const handleMouseMove = (e: MouseEvent) => {
      if (dragging.type === "playhead") {
        const globalTime = getTimeFromX(e.clientX);
        onSeek(clamp(globalTime, 0, totalDuration));
      } else if (dragging.type === "cut") {
        const globalTime = getTimeFromX(e.clientX);
        const span = clipSpans.find((s) => s.clip.id === dragging.clipId);
        if (!span) return;
        const localTime = globalTime - span.globalStart;
        const { clip } = span;
        const idx = dragging.cutIndex;
        const minTime = idx === 0 ? 0.1 : clip.cuts[idx - 1] + 0.1;
        const maxTime =
          idx === clip.cuts.length - 1
            ? clip.duration - 0.1
            : clip.cuts[idx + 1] - 0.1;
        const nextCut = clamp(localTime, minTime, maxTime);
        if (Math.abs(nextCut - clip.cuts[idx]) <= 0.0005) return;
        ensureTransaction();
        const newCuts = [...clip.cuts];
        newCuts[idx] = nextCut;
        onUpdateClipCuts(clip.id, newCuts, clip.removedSegments, false);
      } else if (dragging.type === "caption") {
        const dt = getDeltaTimeFromPx(e.clientX - dragging.originX);
        const minLen = 0.2;
        let nextStart = dragging.origStart;
        let nextEnd = dragging.origEnd;
        if (dragging.edge === "move") {
          const spanLen = dragging.origEnd - dragging.origStart;
          nextStart = Number(
            clamp(
              dragging.origStart + dt,
              0,
              Math.max(0, totalDuration - spanLen)
            ).toFixed(2)
          );
          nextEnd = Number((nextStart + spanLen).toFixed(2));
        } else if (dragging.edge === "start") {
          nextStart = Number(
            clamp(dragging.origStart + dt, 0, dragging.origEnd - minLen).toFixed(
              2
            )
          );
        } else {
          nextEnd = Number(
            clamp(
              dragging.origEnd + dt,
              dragging.origStart + minLen,
              totalDuration
            ).toFixed(2)
          );
        }
        if (
          nextStart === dragging.origStart &&
          nextEnd === dragging.origEnd &&
          !dragCommittedRef.current
        ) {
          return;
        }
        ensureTransaction();
        onTextOverlayTimingChange(dragging.id, nextStart, nextEnd);
      } else if (dragging.type === "audio") {
        const dt = getDeltaTimeFromPx(e.clientX - dragging.originX);
        const minLen = 0.3;
        let nextStart = dragging.origStart;
        let nextEnd = dragging.origEnd;
        if (dragging.edge === "move") {
          const spanLen = dragging.origEnd - dragging.origStart;
          nextStart = Number(
            clamp(
              dragging.origStart + dt,
              0,
              Math.max(0, totalDuration - spanLen)
            ).toFixed(2)
          );
          nextEnd = Number((nextStart + spanLen).toFixed(2));
        } else if (dragging.edge === "start") {
          nextStart = Number(
            clamp(dragging.origStart + dt, 0, dragging.origEnd - minLen).toFixed(
              2
            )
          );
        } else {
          nextEnd = Number(
            clamp(
              dragging.origEnd + dt,
              dragging.origStart + minLen,
              totalDuration
            ).toFixed(2)
          );
        }
        if (
          nextStart === dragging.origStart &&
          nextEnd === dragging.origEnd &&
          !dragCommittedRef.current
        ) {
          return;
        }
        ensureTransaction();
        onAudioOverlayTimingChange(
          nextStart,
          nextEnd >= totalDuration - 0.05 ? null : nextEnd
        );
      }
    };

    const handleMouseUp = () => {
      dragCommittedRef.current = false;
      setDragging(null);
    };

    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mouseup", handleMouseUp);
    return () => {
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
    };
  }, [
    clipSpans,
    dragging,
    getDeltaTimeFromPx,
    getTimeFromX,
    onAudioOverlayTimingChange,
    onBeginTransaction,
    onSeek,
    onTextOverlayTimingChange,
    onUpdateClipCuts,
    totalDuration,
  ]);

  const pct = (time: number) =>
    totalDuration > 0 ? (time / totalDuration) * 100 : 0;

  const totalCuts = clips.reduce((acc, c) => acc + c.cuts.length, 0);
  const allSegments = useMemo(
    () =>
      clipSpans.flatMap((span) =>
        getSegments(
          span.clip.duration,
          span.clip.cuts,
          span.clip.removedSegments
        ).map((seg, segIdx) => ({
          clip: span.clip,
          segIdx,
          globalStart: span.globalStart + seg.start,
          globalEnd: span.globalStart + seg.end,
          kept: seg.kept,
        }))
      ),
    [clipSpans]
  );

  const keptSegments = allSegments.filter((s) => s.kept);
  const totalKeptDuration = keptSegments.reduce(
    (acc, s) => acc + (s.globalEnd - s.globalStart),
    0
  );

  if (totalDuration === 0) {
    return (
      <div className="h-32 bg-surface border-t border-border flex items-center justify-center shrink-0">
        <p className="text-muted text-sm">Load a video to see the timeline</p>
      </div>
    );
  }

  const tickCount = Math.min(40, Math.max(10, Math.round(10 * zoom)));
  const audioStart = audioOverlay?.startTime ?? 0;
  const audioEnd = audioOverlay?.endTime ?? totalDuration;

  return (
    <div className="bg-surface border-t border-border px-4 py-3 shrink-0 select-none">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-2 mb-2.5">
        <button
          onClick={cutAtPlayhead}
          className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-surface-alt text-foreground hover:bg-border transition-colors"
          title="Split clip at current playhead position"
        >
          <Scissors size={14} />
          <span>Cut</span>
        </button>

        <button
          onClick={() => setBladeMode((prev) => !prev)}
          className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors ${
            bladeMode
              ? "bg-accent text-white"
              : "bg-surface-alt text-foreground hover:bg-border"
          }`}
          title="Blade mode: click anywhere on the timeline to place a cut"
        >
          <Crosshair size={14} />
          <span>{bladeMode ? "Blade On" : "Blade"}</span>
        </button>

        {totalCuts > 0 && (
          <>
            <button
              onClick={trimBefore}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-surface-alt text-foreground hover:bg-border transition-colors"
              title="Remove segments before the playhead in the current clip"
            >
              <ArrowLeftToLine size={14} />
              <span>Trim Before</span>
            </button>

            <button
              onClick={trimAfter}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-surface-alt text-foreground hover:bg-border transition-colors"
              title="Remove segments after the playhead in the current clip"
            >
              <ArrowRightToLine size={14} />
              <span>Trim After</span>
            </button>

            <button
              onClick={clearAllCuts}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-surface-alt text-foreground hover:bg-border transition-colors"
              title="Remove all cuts"
            >
              <RotateCcw size={14} />
              <span>Clear cuts</span>
            </button>
          </>
        )}

        {/* Precision millisecond input */}
        <div className="flex items-center gap-1.5 ml-1 pl-2 border-l border-border">
          <input
            type="text"
            value={precisionTimeInput}
            onChange={(e) => setPrecisionTimeInput(e.target.value)}
            placeholder={formatTimeMs(currentTime)}
            title="Start or Cut time (MM:SS.mmm or seconds)"
            className="w-24 px-2 py-1 text-[11px] font-mono bg-surface-alt border border-border rounded focus:outline-none focus:border-accent"
          />
          <span className="text-[11px] text-muted">→</span>
          <input
            type="text"
            value={precisionEndInput}
            onChange={(e) => setPrecisionEndInput(e.target.value)}
            placeholder="End (opt)"
            title="Optional End time (MM:SS.mmm) to trim exact range"
            className="w-24 px-2 py-1 text-[11px] font-mono bg-surface-alt border border-border rounded focus:outline-none focus:border-accent"
          />
          <button
            onClick={applyPrecisionInput}
            className="px-2 py-1 rounded text-[11px] font-medium bg-surface-alt hover:bg-border border border-border transition-colors"
            title="Apply millisecond cut or range trim"
          >
            Apply
          </button>
          {precisionError && (
            <span className="text-[10px] text-danger">{precisionError}</span>
          )}
        </div>

        {/* Zoom controls */}
        <div className="flex items-center gap-1.5 ml-auto">
          <button
            onClick={() => setZoom((z) => Math.max(1, +(z - 0.5).toFixed(1)))}
            disabled={zoom <= 1}
            className="p-1 rounded hover:bg-surface-alt disabled:opacity-30 transition-colors"
            title="Zoom out"
            aria-label="Zoom out timeline"
          >
            <ZoomOut size={14} />
          </button>
          <input
            type="range"
            min={1}
            max={8}
            step={0.5}
            value={zoom}
            onChange={(e) => setZoom(parseFloat(e.target.value))}
            aria-label="Timeline zoom"
            className="w-16 h-1 bg-border rounded-lg appearance-none cursor-pointer"
          />
          <button
            onClick={() => setZoom((z) => Math.min(8, +(z + 0.5).toFixed(1)))}
            disabled={zoom >= 8}
            className="p-1 rounded hover:bg-surface-alt disabled:opacity-30 transition-colors"
            title="Zoom in"
            aria-label="Zoom in timeline"
          >
            <ZoomIn size={14} />
          </button>
          <span className="text-[10px] font-mono text-muted w-7 text-right">
            {zoom.toFixed(1)}x
          </span>

          <span className="text-xs text-muted ml-2 hidden md:inline">
            {clips.length > 1 ? `${clips.length} clips · ` : ""}
            {totalCuts > 0 ? (
              <>
                {keptSegments.length}/{allSegments.length} kept &middot; Out:{" "}
                {formatTimeMs(totalKeptDuration)}
              </>
            ) : (
              <>Total: {formatTimeMs(totalDuration)}</>
            )}
          </span>
        </div>
      </div>

      {/* Scrollable zoom container */}
      <div className="overflow-x-auto pb-1">
        <div
          style={{ width: `${zoom * 100}%`, minWidth: "100%" }}
          className="space-y-1.5"
        >
          {/* Main Video Track */}
          <div
            ref={trackRef}
            className={`relative h-20 bg-surface-alt rounded-lg overflow-hidden ${
              bladeMode ? "cursor-crosshair" : "cursor-pointer"
            }`}
            onClick={handleTrackClick}
            onMouseMove={handleTrackMouseMove}
            onMouseLeave={handleTrackMouseLeave}
          >
            {clipSpans.map((span, clipIdx) => {
              const { clip, globalStart, globalEnd } = span;
              const isSelected = activeSpan?.clip.id === clip.id;
              const segs = getSegments(
                clip.duration,
                clip.cuts,
                clip.removedSegments
              );

              return (
                <div
                  key={clip.id}
                  className={`absolute top-0 bottom-0 overflow-hidden border-r border-background/70 ${
                    isSelected ? "ring-1 ring-inset ring-accent/70" : ""
                  }`}
                  style={{
                    left: `${pct(globalStart)}%`,
                    width: `${pct(globalEnd - globalStart)}%`,
                  }}
                  onClick={() => onSelectClip(clip.id)}
                >
                  {clip.thumbnails.length > 0 && (
                    <div className="absolute inset-0 flex opacity-45 pointer-events-none">
                      {clip.thumbnails.map((src, tIdx) => (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          key={tIdx}
                          src={src}
                          alt=""
                          className="h-full flex-1 object-cover min-w-0"
                        />
                      ))}
                    </div>
                  )}

                  {clip.waveform.length > 0 && (
                    <div className="absolute inset-x-0 bottom-3 h-7 flex items-end gap-[1px] px-0.5 pointer-events-none opacity-65">
                      {clip.waveform.map((peak, wIdx) => (
                        <div
                          key={wIdx}
                          className="flex-1 bg-accent/80 rounded-t-[1px]"
                          style={{ height: `${Math.max(8, peak * 100)}%` }}
                        />
                      ))}
                    </div>
                  )}

                  {segs.map((seg, sIdx) => {
                    const segLeft =
                      clip.duration > 0 ? (seg.start / clip.duration) * 100 : 0;
                    const segWidth =
                      clip.duration > 0
                        ? ((seg.end - seg.start) / clip.duration) * 100
                        : 100;
                    return (
                      <div
                        key={sIdx}
                        className={`absolute top-0 bottom-0 transition-colors ${
                          seg.kept
                            ? "bg-accent/15 hover:bg-accent/25"
                            : "bg-danger/35 hover:bg-danger/45"
                        }`}
                        style={{
                          left: `${segLeft}%`,
                          width: `${segWidth}%`,
                        }}
                        onClick={(e) => {
                          if (!bladeMode && clip.cuts.length > 0) {
                            e.stopPropagation();
                            toggleSegment(clip, sIdx);
                          }
                        }}
                      >
                        {clip.cuts.length > 0 && segWidth > 8 && (
                          <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                            <span
                              className={`text-[10px] font-medium px-1.5 py-0.5 rounded backdrop-blur-xs ${
                                seg.kept
                                  ? "text-white bg-black/50"
                                  : "text-white bg-danger/80 line-through"
                              }`}
                            >
                              {formatTimeMs(seg.end - seg.start)}
                            </span>
                          </div>
                        )}
                      </div>
                    );
                  })}

                  {clips.length > 1 && (
                    <div className="absolute top-1 left-1 right-1 flex items-center justify-between gap-1 z-10 pointer-events-none">
                      <span className="text-[10px] font-medium bg-black/65 text-white px-1.5 py-0.5 rounded truncate max-w-[65%]">
                        {clipIdx + 1}. {clip.name}
                      </span>
                      <div className="flex items-center gap-0.5 pointer-events-auto">
                        {clipIdx > 0 && (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              onMoveClip(clip.id, -1);
                            }}
                            className="p-0.5 rounded bg-black/65 text-white hover:bg-accent transition-colors"
                            title="Move clip left"
                          >
                            <ChevronLeft size={10} />
                          </button>
                        )}
                        {clipIdx < clips.length - 1 && (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              onMoveClip(clip.id, 1);
                            }}
                            className="p-0.5 rounded bg-black/65 text-white hover:bg-accent transition-colors"
                            title="Move clip right"
                          >
                            <ChevronRight size={10} />
                          </button>
                        )}
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            onRemoveClip(clip.id);
                          }}
                          className="p-0.5 rounded bg-black/65 text-white hover:bg-danger transition-colors"
                          title="Remove clip"
                        >
                          <X size={10} />
                        </button>
                      </div>
                    </div>
                  )}

                  {clip.cuts.map((cutTime, cIdx) => {
                    const cutLeftPct =
                      clip.duration > 0 ? (cutTime / clip.duration) * 100 : 0;
                    return (
                      <div
                        key={`cut-${clip.id}-${cIdx}`}
                        className="absolute top-0 bottom-0 z-20 group"
                        style={{
                          left: `calc(${cutLeftPct}% - 6px)`,
                          width: "12px",
                        }}
                        onMouseDown={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          setDragging({
                            type: "cut",
                            clipId: clip.id,
                            cutIndex: cIdx,
                          });
                        }}
                      >
                        <div className="absolute left-1/2 -translate-x-1/2 top-0 bottom-0 w-0.5 bg-foreground/80 group-hover:bg-accent transition-colors" />
                        <div className="absolute left-1/2 -translate-x-1/2 top-0 w-3 h-4 bg-foreground/85 group-hover:bg-accent rounded-b cursor-col-resize transition-colors flex items-end justify-center pb-0.5">
                          <Scissors size={8} className="text-background" />
                        </div>
                        <button
                          className="absolute left-1/2 -translate-x-1/2 bottom-3 hidden group-hover:flex items-center justify-center w-4 h-4 bg-danger rounded-full shadow"
                          onClick={(e) => {
                            e.stopPropagation();
                            removeCut(clip, cIdx);
                          }}
                          title="Remove this cut"
                        >
                          <Trash2 size={8} className="text-white" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              );
            })}

            {bladeMode && bladePreview !== null && (
              <div
                className="absolute top-0 bottom-0 w-0.5 bg-accent pointer-events-none z-20"
                style={{ left: `${pct(bladePreview)}%` }}
              >
                <div className="absolute left-1/2 -translate-x-1/2 top-1/2 -translate-y-1/2 bg-surface/90 rounded-full p-0.5">
                  <Scissors size={12} className="text-accent" />
                </div>
              </div>
            )}

            <div
              className="absolute top-0 bottom-0 w-0.5 bg-danger z-30"
              style={{ left: `${pct(currentTime)}%` }}
              onMouseDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setDragging({ type: "playhead" });
              }}
            >
              <div className="absolute -top-0.5 left-1/2 -translate-x-1/2 w-2.5 h-2.5 bg-danger rounded-full cursor-grab shadow" />
            </div>

            <div className="absolute bottom-0 left-0 right-0 flex justify-between px-1 pb-0.5 pointer-events-none bg-gradient-to-t from-black/45 to-transparent">
              {Array.from({ length: tickCount + 1 }, (_, i) => (
                <span
                  key={i}
                  className="text-[9px] text-white/80 font-mono drop-shadow"
                >
                  {formatTimeMs((totalDuration / tickCount) * i)}
                </span>
              ))}
            </div>
          </div>

          {/* Interactive Secondary Track: Text Captions (drag to move, edges to resize) */}
          {textOverlays.length > 0 && (
            <div className="relative h-7 bg-surface-alt/70 rounded flex items-center overflow-hidden border border-border/60">
              <span className="absolute left-1.5 z-10 text-[9px] text-muted flex items-center gap-1 pointer-events-none">
                <Type size={10} /> Captions
              </span>
              {textOverlays.map((cap) => {
                const left = pct(cap.startTime);
                const width = Math.max(
                  1.5,
                  pct(Math.min(cap.endTime, totalDuration) - cap.startTime)
                );
                return (
                  <div
                    key={cap.id}
                    className="absolute top-0.5 bottom-0.5 rounded bg-emerald-500/25 border border-emerald-500/60 flex items-center cursor-grab active:cursor-grabbing hover:bg-emerald-500/35 group"
                    style={{ left: `${left}%`, width: `${width}%` }}
                    title={`Drag to move or resize: ${cap.text} (${formatTimeMs(cap.startTime)} → ${formatTimeMs(cap.endTime)})`}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setDragging({
                        type: "caption",
                        id: cap.id,
                        edge: "move",
                        originX: e.clientX,
                        origStart: cap.startTime,
                        origEnd: cap.endTime,
                      });
                    }}
                    onClick={(e) => {
                      e.stopPropagation();
                      onSeek(cap.startTime);
                    }}
                  >
                    {/* Left resize handle */}
                    <div
                      className="w-1.5 h-full cursor-ew-resize bg-emerald-500/50 hover:bg-emerald-400 rounded-l shrink-0"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        setDragging({
                          type: "caption",
                          id: cap.id,
                          edge: "start",
                          originX: e.clientX,
                          origStart: cap.startTime,
                          origEnd: cap.endTime,
                        });
                      }}
                    />
                    <span className="text-[9px] text-emerald-400 truncate font-medium px-1 flex-1 pointer-events-none">
                      {cap.text || "(empty)"}
                    </span>
                    {/* Right resize handle */}
                    <div
                      className="w-1.5 h-full cursor-ew-resize bg-emerald-500/50 hover:bg-emerald-400 rounded-r shrink-0"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        setDragging({
                          type: "caption",
                          id: cap.id,
                          edge: "end",
                          originX: e.clientX,
                          origStart: cap.startTime,
                          origEnd: cap.endTime,
                        });
                      }}
                    />
                  </div>
                );
              })}
            </div>
          )}

          {/* Interactive Secondary Track: Audio Overlay (drag or keyboard arrows to offset/trim) */}
          {audioOverlay && (
            <div className="relative h-7 bg-surface-alt/70 rounded overflow-hidden border border-border/60">
              <div
                tabIndex={0}
                role="slider"
                aria-label={`Background audio timing: ${audioOverlay.name}`}
                aria-valuemin={0}
                aria-valuemax={Number(totalDuration.toFixed(2))}
                aria-valuenow={Number(audioStart.toFixed(2))}
                className="absolute top-0.5 bottom-0.5 bg-amber-500/20 border border-amber-500/50 rounded flex items-center cursor-grab active:cursor-grabbing hover:bg-amber-500/30 focus:outline-none focus:ring-1 focus:ring-amber-400"
                style={{
                  left: `${pct(audioStart)}%`,
                  width: `${Math.max(2, pct(Math.max(0.3, audioEnd - audioStart)))}%`,
                }}
                title={`Drag or use arrow keys to offset audio (${formatTimeMs(audioStart)} → ${formatTimeMs(audioEnd)})`}
                onMouseDown={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setDragging({
                    type: "audio",
                    edge: "move",
                    originX: e.clientX,
                    origStart: audioStart,
                    origEnd: audioEnd,
                  });
                }}
                onKeyDown={(e) => {
                  if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
                  e.preventDefault();
                  e.stopPropagation();
                  const step = e.shiftKey ? 1 : 0.25;
                  const dir = e.key === "ArrowRight" ? 1 : -1;
                  const spanLen = audioEnd - audioStart;
                  const nextStart = clamp(
                    audioStart + dir * step,
                    0,
                    Math.max(0, totalDuration - spanLen)
                  );
                  const nextEnd = nextStart + spanLen;
                  onAudioOverlayTimingChange(
                    Number(nextStart.toFixed(2)),
                    nextEnd >= totalDuration - 0.05
                      ? null
                      : Number(nextEnd.toFixed(2)),
                    true
                  );
                }}
              >
                <div
                  tabIndex={0}
                  role="slider"
                  aria-label="Background audio start time"
                  aria-valuemin={0}
                  aria-valuemax={Number(Math.max(0, audioEnd - 0.3).toFixed(2))}
                  aria-valuenow={Number(audioStart.toFixed(2))}
                  className="w-1.5 h-full cursor-ew-resize bg-amber-500/60 hover:bg-amber-400 focus:bg-amber-300 focus:outline-none rounded-l shrink-0"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setDragging({
                      type: "audio",
                      edge: "start",
                      originX: e.clientX,
                      origStart: audioStart,
                      origEnd: audioEnd,
                    });
                  }}
                  onKeyDown={(e) => {
                    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
                    e.preventDefault();
                    e.stopPropagation();
                    const step = e.shiftKey ? 1 : 0.25;
                    const dir = e.key === "ArrowRight" ? 1 : -1;
                    const nextStart = clamp(
                      audioStart + dir * step,
                      0,
                      Math.max(0, audioEnd - 0.3)
                    );
                    onAudioOverlayTimingChange(
                      Number(nextStart.toFixed(2)),
                      audioEnd >= totalDuration - 0.05 ? null : audioEnd,
                      true
                    );
                  }}
                />
                <div className="flex items-center gap-1.5 px-1.5 text-[10px] text-amber-500 flex-1 min-w-0 pointer-events-none">
                  <Music size={11} className="shrink-0" />
                  <span className="truncate font-medium">
                    {audioOverlay.name}
                  </span>
                  <span className="ml-auto font-mono text-[9px] opacity-80 shrink-0">
                    Vol {Math.round(audioOverlay.volume * 100)}%
                    {audioOverlay.ducking ? " · Duck" : ""}
                  </span>
                </div>
                <div
                  tabIndex={0}
                  role="slider"
                  aria-label="Background audio end time"
                  aria-valuemin={Number((audioStart + 0.3).toFixed(2))}
                  aria-valuemax={Number(totalDuration.toFixed(2))}
                  aria-valuenow={Number(audioEnd.toFixed(2))}
                  className="w-1.5 h-full cursor-ew-resize bg-amber-500/60 hover:bg-amber-400 focus:bg-amber-300 focus:outline-none rounded-r shrink-0"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setDragging({
                      type: "audio",
                      edge: "end",
                      originX: e.clientX,
                      origStart: audioStart,
                      origEnd: audioEnd,
                    });
                  }}
                  onKeyDown={(e) => {
                    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
                    e.preventDefault();
                    e.stopPropagation();
                    const step = e.shiftKey ? 1 : 0.25;
                    const dir = e.key === "ArrowRight" ? 1 : -1;
                    const nextEnd = clamp(
                      audioEnd + dir * step,
                      audioStart + 0.3,
                      totalDuration
                    );
                    onAudioOverlayTimingChange(
                      audioStart,
                      nextEnd >= totalDuration - 0.05
                        ? null
                        : Number(nextEnd.toFixed(2)),
                      true
                    );
                  }}
                />
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Segment toggle chips */}
      {totalCuts > 0 && (
        <div className="flex flex-wrap gap-1.5 mt-2">
          {allSegments.map((seg, i) => (
            <button
              key={`${seg.clip.id}-${seg.segIdx}`}
              onClick={() => toggleSegment(seg.clip, seg.segIdx)}
              className={`text-[10px] px-2 py-0.5 rounded font-medium transition-colors ${
                seg.kept
                  ? "bg-accent/15 text-accent hover:bg-accent/25"
                  : "bg-danger/15 text-danger hover:bg-danger/25 line-through"
              }`}
              title={
                seg.kept
                  ? "Click to remove this segment"
                  : "Click to keep this segment"
              }
            >
              Seg {i + 1}: {formatTimeMs(seg.globalStart)} →{" "}
              {formatTimeMs(seg.globalEnd)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
