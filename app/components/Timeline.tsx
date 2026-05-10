"use client";

import { useCallback, useRef, useState, useEffect } from "react";
import { Scissors, Trash2, RotateCcw, ArrowLeftToLine, ArrowRightToLine } from "lucide-react";

export interface Segment {
  start: number;
  end: number;
  kept: boolean;
}

interface TimelineProps {
  duration: number;
  currentTime: number;
  cuts: number[];
  removedSegments: Set<number>;
  onCutsChange: (cuts: number[]) => void;
  onRemovedSegmentsChange: (removed: Set<number>) => void;
  onSeek: (time: number) => void;
}

export function getSegments(
  duration: number,
  cuts: number[],
  removedSegments: Set<number>
): Segment[] {
  if (duration === 0) return [];
  const boundaries = [0, ...cuts, duration];
  const segments: Segment[] = [];
  for (let i = 0; i < boundaries.length - 1; i++) {
    segments.push({
      start: boundaries[i],
      end: boundaries[i + 1],
      kept: !removedSegments.has(i),
    });
  }
  return segments;
}

export default function Timeline({
  duration,
  currentTime,
  cuts,
  removedSegments,
  onCutsChange,
  onRemovedSegmentsChange,
  onSeek,
}: TimelineProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState<
    | { type: "playhead" }
    | { type: "cut"; index: number }
    | null
  >(null);
  const [bladeMode, setBladeMode] = useState(false);
  const [bladePreview, setBladePreview] = useState<number | null>(null);

  const cutAtPlayhead = useCallback(() => {
    if (duration === 0) return;
    const time = currentTime;
    const MIN_SEGMENT = 0.1;
    const allBoundaries = [0, ...cuts, duration];
    const tooClose = allBoundaries.some((b) => Math.abs(b - time) < MIN_SEGMENT);
    if (tooClose) return;

    const newCuts = [...cuts, time].sort((a, b) => a - b);
    const insertIdx = newCuts.indexOf(time);

    const newRemoved = new Set<number>();
    for (const oldIdx of removedSegments) {
      if (oldIdx < insertIdx) {
        newRemoved.add(oldIdx);
      } else if (oldIdx === insertIdx) {
        newRemoved.add(oldIdx);
        newRemoved.add(oldIdx + 1);
      } else {
        newRemoved.add(oldIdx + 1);
      }
    }
    onCutsChange(newCuts);
    onRemovedSegmentsChange(newRemoved);
  }, [currentTime, duration, cuts, removedSegments, onCutsChange, onRemovedSegmentsChange]);

  const trimBefore = useCallback(() => {
    if (duration === 0 || cuts.length === 0) return;
    const segs = getSegments(duration, cuts, removedSegments);
    const newRemoved = new Set(removedSegments);
    const keptCount = segs.filter((s) => s.kept).length;
    let wouldRemove = 0;
    for (let i = 0; i < segs.length; i++) {
      if (segs[i].end <= currentTime + 0.01 && !newRemoved.has(i)) {
        wouldRemove++;
      }
    }
    if (keptCount - wouldRemove < 1) return;
    for (let i = 0; i < segs.length; i++) {
      if (segs[i].end <= currentTime + 0.01) {
        newRemoved.add(i);
      }
    }
    onRemovedSegmentsChange(newRemoved);
  }, [currentTime, duration, cuts, removedSegments, onRemovedSegmentsChange]);

  const trimAfter = useCallback(() => {
    if (duration === 0 || cuts.length === 0) return;
    const segs = getSegments(duration, cuts, removedSegments);
    const newRemoved = new Set(removedSegments);
    const keptCount = segs.filter((s) => s.kept).length;
    let wouldRemove = 0;
    for (let i = 0; i < segs.length; i++) {
      if (segs[i].start >= currentTime - 0.01 && !newRemoved.has(i)) {
        wouldRemove++;
      }
    }
    if (keptCount - wouldRemove < 1) return;
    for (let i = 0; i < segs.length; i++) {
      if (segs[i].start >= currentTime - 0.01) {
        newRemoved.add(i);
      }
    }
    onRemovedSegmentsChange(newRemoved);
  }, [currentTime, duration, cuts, removedSegments, onRemovedSegmentsChange]);

  const clamp = (val: number, min: number, max: number) =>
    Math.min(Math.max(val, min), max);

  const getTimeFromX = useCallback(
    (clientX: number) => {
      const track = trackRef.current;
      if (!track || duration === 0) return 0;
      const rect = track.getBoundingClientRect();
      const ratio = clamp((clientX - rect.left) / rect.width, 0, 1);
      return ratio * duration;
    },
    [duration]
  );

  const segments = getSegments(duration, cuts, removedSegments);

  const handleTrackClick = useCallback(
    (e: React.MouseEvent) => {
      if (dragging) return;
      const time = getTimeFromX(e.clientX);

      if (bladeMode) {
        // Place a cut at this time
        const MIN_SEGMENT = 0.1;
        // Don't place too close to existing cuts or boundaries
        const allBoundaries = [0, ...cuts, duration];
        const tooClose = allBoundaries.some(
          (b) => Math.abs(b - time) < MIN_SEGMENT
        );
        if (tooClose) return;

        const newCuts = [...cuts, time].sort((a, b) => a - b);
        onCutsChange(newCuts);

        // Recalculate removed segments indices since a new cut was added
        const insertIdx = newCuts.indexOf(time);
        // The segment that was split is at index insertIdx in the old segments
        // We need to remap removedSegments
        const newRemoved = new Set<number>();
        for (const oldIdx of removedSegments) {
          if (oldIdx < insertIdx) {
            newRemoved.add(oldIdx);
          } else if (oldIdx === insertIdx) {
            // The old segment that contained this cut is now split into two
            // Both halves inherit the removed state
            newRemoved.add(oldIdx);
            newRemoved.add(oldIdx + 1);
          } else {
            newRemoved.add(oldIdx + 1);
          }
        }
        onRemovedSegmentsChange(newRemoved);
        return;
      }

      onSeek(time);
    },
    [dragging, getTimeFromX, bladeMode, cuts, duration, removedSegments, onCutsChange, onRemovedSegmentsChange, onSeek]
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

  const toggleSegment = useCallback(
    (segIndex: number) => {
      const newRemoved = new Set(removedSegments);
      if (newRemoved.has(segIndex)) {
        newRemoved.delete(segIndex);
      } else {
        // Don't allow removing all segments
        const keptCount = segments.filter((s) => s.kept).length;
        if (keptCount <= 1) return;
        newRemoved.add(segIndex);
      }
      onRemovedSegmentsChange(newRemoved);
    },
    [removedSegments, segments, onRemovedSegmentsChange]
  );

  const removeCut = useCallback(
    (cutIndex: number) => {
      const newCuts = cuts.filter((_, i) => i !== cutIndex);
      // Remap removed segments: merging segment cutIndex and cutIndex+1
      const newRemoved = new Set<number>();
      for (const oldIdx of removedSegments) {
        if (oldIdx <= cutIndex) {
          newRemoved.add(oldIdx);
        } else if (oldIdx === cutIndex + 1) {
          // Merged with previous — if previous was removed, keep it removed
          if (removedSegments.has(cutIndex)) {
            newRemoved.add(cutIndex);
          }
        } else {
          newRemoved.add(oldIdx - 1);
        }
      }
      onCutsChange(newCuts);
      onRemovedSegmentsChange(newRemoved);
    },
    [cuts, removedSegments, onCutsChange, onRemovedSegmentsChange]
  );

  const clearAllCuts = useCallback(() => {
    onCutsChange([]);
    onRemovedSegmentsChange(new Set());
  }, [onCutsChange, onRemovedSegmentsChange]);

  // Drag handling for playhead and cut markers
  useEffect(() => {
    if (!dragging) return;

    const handleMouseMove = (e: MouseEvent) => {
      const time = getTimeFromX(e.clientX);
      if (dragging.type === "playhead") {
        onSeek(clamp(time, 0, duration));
      } else if (dragging.type === "cut") {
        const idx = dragging.index;
        const minTime = idx === 0 ? 0.1 : cuts[idx - 1] + 0.1;
        const maxTime =
          idx === cuts.length - 1 ? duration - 0.1 : cuts[idx + 1] - 0.1;
        const newCuts = [...cuts];
        newCuts[idx] = clamp(time, minTime, maxTime);
        onCutsChange(newCuts);
      }
    };

    const handleMouseUp = () => setDragging(null);

    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mouseup", handleMouseUp);
    return () => {
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
    };
  }, [dragging, duration, cuts, getTimeFromX, onCutsChange, onSeek]);

  const pct = (time: number) => (duration > 0 ? (time / duration) * 100 : 0);

  const formatTime = (seconds: number) => {
    const m = Math.floor(seconds / 60);
    const s = Math.floor(seconds % 60);
    const ms = Math.floor((seconds % 1) * 1000);
    return `${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}.${ms.toString().padStart(3, "0")}`;
  };

  const keptSegments = segments.filter((s) => s.kept);
  const totalKeptDuration = keptSegments.reduce(
    (acc, s) => acc + (s.end - s.start),
    0
  );

  if (duration === 0) {
    return (
      <div className="h-32 bg-surface border-t border-border flex items-center justify-center">
        <p className="text-muted text-sm">Load a video to see the timeline</p>
      </div>
    );
  }

  return (
    <div className="bg-surface border-t border-border px-4 py-3 shrink-0">
      {/* Toolbar */}
      <div className="flex items-center gap-3 mb-3">
        <button
          onClick={cutAtPlayhead}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-surface-alt text-foreground hover:bg-border transition-colors"
          title="Split at current playhead position"
        >
          <Scissors size={14} />
          <span>Cut</span>
        </button>

        {cuts.length > 0 && (
          <>
            <button
              onClick={trimBefore}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-surface-alt text-foreground hover:bg-border transition-colors"
              title="Remove everything before the playhead"
            >
              <ArrowLeftToLine size={14} />
              <span>Trim Before</span>
            </button>

            <button
              onClick={trimAfter}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-surface-alt text-foreground hover:bg-border transition-colors"
              title="Remove everything after the playhead"
            >
              <ArrowRightToLine size={14} />
              <span>Trim After</span>
            </button>
          </>
        )}

        {cuts.length > 0 && (
          <button
            onClick={clearAllCuts}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-surface-alt text-foreground hover:bg-border transition-colors"
            title="Remove all cuts"
          >
            <RotateCcw size={14} />
            <span>Clear cuts</span>
          </button>
        )}

        <span className="text-xs text-muted ml-auto">
          {cuts.length > 0 ? (
            <>
              {segments.length} segments &middot;{" "}
              {keptSegments.length} kept &middot;{" "}
              Output: {formatTime(totalKeptDuration)}
            </>
          ) : (
            <>Full clip: {formatTime(duration)}</>
          )}
        </span>
      </div>

      {/* Timeline track */}
      <div
        ref={trackRef}
        className={`relative h-14 bg-surface-alt rounded-lg select-none ${
          bladeMode ? "cursor-crosshair" : "cursor-pointer"
        }`}
        onClick={handleTrackClick}
        onMouseMove={handleTrackMouseMove}
        onMouseLeave={handleTrackMouseLeave}
      >
        {/* Segments */}
        {segments.map((seg, i) => (
          <div
            key={i}
            className={`absolute top-0 bottom-0 transition-colors ${
              seg.kept
                ? "bg-accent/20 hover:bg-accent/30"
                : "bg-danger/15 hover:bg-danger/25"
            }`}
            style={{
              left: `${pct(seg.start)}%`,
              width: `${pct(seg.end) - pct(seg.start)}%`,
            }}
            onClick={(e) => {
              if (!bladeMode && cuts.length > 0) {
                e.stopPropagation();
                toggleSegment(i);
              }
            }}
          >
            {/* Segment label */}
            {cuts.length > 0 && pct(seg.end) - pct(seg.start) > 5 && (
              <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                <span
                  className={`text-[10px] font-medium px-1.5 py-0.5 rounded ${
                    seg.kept
                      ? "text-accent bg-accent/10"
                      : "text-danger bg-danger/10 line-through"
                  }`}
                >
                  {formatTime(seg.end - seg.start)}
                </span>
              </div>
            )}
          </div>
        ))}

        {/* Cut markers */}
        {cuts.map((cutTime, i) => (
          <div
            key={`cut-${i}`}
            className="absolute top-0 bottom-0 z-10 group"
            style={{ left: `calc(${pct(cutTime)}% - 6px)`, width: "12px" }}
            onMouseDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setDragging({ type: "cut", index: i });
            }}
          >
            {/* Cut line */}
            <div className="absolute left-1/2 -translate-x-1/2 top-0 bottom-0 w-0.5 bg-foreground/60 group-hover:bg-foreground transition-colors" />
            {/* Drag handle */}
            <div className="absolute left-1/2 -translate-x-1/2 top-0 w-3 h-4 bg-foreground/70 group-hover:bg-foreground rounded-b cursor-col-resize transition-colors flex items-end justify-center pb-0.5">
              <Scissors size={8} className="text-background" />
            </div>
            {/* Delete button */}
            <button
              className="absolute left-1/2 -translate-x-1/2 -bottom-5 hidden group-hover:flex items-center justify-center w-4 h-4 bg-danger rounded-full"
              onClick={(e) => {
                e.stopPropagation();
                removeCut(i);
              }}
              title="Remove this cut"
            >
              <Trash2 size={8} className="text-white" />
            </button>
          </div>
        ))}

        {/* Blade preview line */}
        {bladeMode && bladePreview !== null && (
          <div
            className="absolute top-0 bottom-0 w-0.5 bg-accent/50 pointer-events-none z-10"
            style={{ left: `${pct(bladePreview)}%` }}
          >
            <div className="absolute left-1/2 -translate-x-1/2 top-1/2 -translate-y-1/2">
              <Scissors size={12} className="text-accent" />
            </div>
          </div>
        )}

        {/* Playhead */}
        <div
          className="absolute top-0 bottom-0 w-0.5 bg-danger z-20"
          style={{ left: `${pct(currentTime)}%` }}
          onMouseDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setDragging({ type: "playhead" });
          }}
        >
          <div className="absolute -top-1 left-1/2 -translate-x-1/2 w-2.5 h-2.5 bg-danger rounded-full cursor-grab" />
        </div>

        {/* Time markers */}
        <div className="absolute bottom-0 left-0 right-0 flex justify-between px-1 pb-0.5">
          {Array.from({ length: 11 }, (_, i) => (
            <span key={i} className="text-[9px] text-muted/50 font-mono">
              {formatTime((duration / 10) * i)}
            </span>
          ))}
        </div>
      </div>

      {/* Segment list (when there are cuts) */}
      {cuts.length > 0 && (
        <div className="flex flex-wrap gap-1.5 mt-2">
          {segments.map((seg, i) => (
            <button
              key={i}
              onClick={() => toggleSegment(i)}
              className={`text-[10px] px-2 py-1 rounded font-medium transition-colors ${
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
              Seg {i + 1}: {formatTime(seg.start)} → {formatTime(seg.end)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
