"use client";

import { useRef, useEffect, useCallback, useState, useMemo } from "react";
import { Play, Pause, SkipBack, Volume2, VolumeX } from "lucide-react";
import {
  getSegments,
  type AudioOverlay,
  type Clip,
  type TextOverlay,
  type TransitionSettings,
  type WatermarkOverlay,
} from "../types/editor";

interface VideoPreviewProps {
  clips: Clip[];
  currentTime: number; // Global timeline time across all clips
  totalDuration: number;
  onTimeUpdate: (globalTime: number) => void;
  onRegisterSeek: (seekFn: (globalTime: number) => void) => void;
  transitions: TransitionSettings;
  audioOverlay: AudioOverlay | null;
  textOverlays: TextOverlay[];
  watermark: WatermarkOverlay;
}

interface ClipOffset {
  clip: Clip;
  globalStart: number;
  globalEnd: number;
}

export default function VideoPreview({
  clips,
  currentTime,
  totalDuration,
  onTimeUpdate,
  onRegisterSeek,
  transitions,
  audioOverlay,
  textOverlays,
  watermark,
}: VideoPreviewProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const bgAudioRef = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);

  // Track which clip is loaded into the <video> element
  const clipOffsets: ClipOffset[] = useMemo(() => {
    const offsets: ClipOffset[] = [];
    let cursor = 0;
    for (const clip of clips) {
      const start = cursor;
      const end = cursor + clip.duration;
      cursor = end;
      offsets.push({ clip, globalStart: start, globalEnd: end });
    }
    return offsets;
  }, [clips]);

  // Find active clip index for currentTime
  let activeClipIndex = 0;
  for (let i = 0; i < clipOffsets.length; i++) {
    const info = clipOffsets[i];
    if (
      currentTime >= info.globalStart &&
      (currentTime < info.globalEnd || i === clipOffsets.length - 1)
    ) {
      activeClipIndex = i;
      break;
    }
  }
  const activeClipOffset = clipOffsets[activeClipIndex] ?? null;

  const pendingSeekRef = useRef<{
    localTime: number;
    autoPlay: boolean;
  } | null>(null);

  const activeClipUrl = activeClipOffset?.clip.url ?? null;

  // Compute global kept intervals for segment-skipping during playback
  const keptGlobalRanges = useMemo(() => {
    const ranges: { start: number; end: number; clipIndex: number; clipStart: number }[] =
      [];
    clipOffsets.forEach((info, clipIndex) => {
      const segs = getSegments(
        info.clip.duration,
        info.clip.cuts,
        info.clip.removedSegments
      );
      for (const seg of segs) {
        if (seg.kept) {
          ranges.push({
            start: info.globalStart + seg.start,
            end: info.globalStart + seg.end,
            clipIndex,
            clipStart: info.globalStart,
          });
        }
      }
    });
    return ranges;
  }, [clipOffsets]);

  // Sync background audio overlay with video playback
  const syncBgAudio = useCallback(
    (globalTime: number, shouldPlay: boolean) => {
      const audio = bgAudioRef.current;
      if (!audio || !audioOverlay) return;
      const bgVol = audioOverlay.ducking
        ? Math.max(
            0.05,
            audioOverlay.volume * (1 - audioOverlay.duckAmount * 0.7)
          )
        : audioOverlay.volume;
      audio.volume = muted ? 0 : bgVol;
      if (audio.duration && isFinite(audio.duration) && audio.duration > 0) {
        const target = globalTime % audio.duration;
        if (Math.abs(audio.currentTime - target) > 0.35) {
          audio.currentTime = target;
        }
      }
      if (shouldPlay && audio.paused) {
        audio.play().catch(() => {});
      } else if (!shouldPlay && !audio.paused) {
        audio.pause();
      }
    },
    [audioOverlay, muted]
  );

  // Register global seek handler for parent / Timeline
  const seekGlobal = useCallback(
    (targetGlobalTime: number) => {
      const clamped = Math.max(0, Math.min(targetGlobalTime, totalDuration));
      onTimeUpdate(clamped);

      const targetInfo =
        clipOffsets.find(
          (info, i) =>
            clamped >= info.globalStart &&
            (clamped < info.globalEnd || i === clipOffsets.length - 1)
        ) ?? clipOffsets[0];

      if (!targetInfo) return;
      const localTime = Math.max(
        0,
        Math.min(clamped - targetInfo.globalStart, targetInfo.clip.duration)
      );

      const video = videoRef.current;
      if (!video) return;

      if (activeClipOffset && targetInfo.clip.id === activeClipOffset.clip.id) {
        video.currentTime = localTime;
      } else {
        pendingSeekRef.current = { localTime, autoPlay: !video.paused };
      }
      syncBgAudio(clamped, !video.paused);
    },
    [activeClipOffset, clipOffsets, onTimeUpdate, syncBgAudio, totalDuration]
  );

  useEffect(() => {
    onRegisterSeek(seekGlobal);
  }, [onRegisterSeek, seekGlobal]);

  // Apply pending seek after <video> switches src across clips
  const handleLoadedData = useCallback(() => {
    const video = videoRef.current;
    if (!video || !pendingSeekRef.current) return;
    const { localTime, autoPlay } = pendingSeekRef.current;
    pendingSeekRef.current = null;
    video.currentTime = localTime;
    if (autoPlay) {
      video.play().catch(() => {});
    }
  }, []);

  const togglePlay = useCallback(() => {
    const video = videoRef.current;
    if (!video || !activeClipOffset) return;
    if (video.paused) {
      // If playhead is inside a removed segment, jump to next kept range (or first)
      const inKept = keptGlobalRanges.some(
        (r) => currentTime >= r.start - 0.02 && currentTime < r.end - 0.02
      );
      if (!inKept && keptGlobalRanges.length > 0) {
        const nextRange =
          keptGlobalRanges.find((r) => r.start > currentTime) ??
          keptGlobalRanges[0];
        seekGlobal(nextRange.start);
      }
      video.play().catch(() => {});
      setPlaying(true);
      syncBgAudio(currentTime, true);
    } else {
      video.pause();
      setPlaying(false);
      syncBgAudio(currentTime, false);
    }
  }, [activeClipOffset, currentTime, keptGlobalRanges, seekGlobal, syncBgAudio]);

  const handleTimeUpdate = useCallback(() => {
    const video = videoRef.current;
    if (!video || !activeClipOffset) return;

    const globalTime = activeClipOffset.globalStart + video.currentTime;

    // During playback, automatically skip removed segments
    if (!video.paused && keptGlobalRanges.length > 0) {
      const currentRange = keptGlobalRanges.find(
        (r) => globalTime >= r.start - 0.04 && globalTime <= r.end + 0.04
      );
      if (!currentRange) {
        const nextRange = keptGlobalRanges.find((r) => r.start > globalTime);
        if (nextRange) {
          if (nextRange.clipIndex === activeClipIndex) {
            video.currentTime = nextRange.start - activeClipOffset.globalStart;
            onTimeUpdate(nextRange.start);
          } else {
            pendingSeekRef.current = {
              localTime: nextRange.start - nextRange.clipStart,
              autoPlay: true,
            };
            onTimeUpdate(nextRange.start);
          }
          syncBgAudio(nextRange.start, true);
          return;
        } else {
          video.pause();
          setPlaying(false);
          syncBgAudio(globalTime, false);
          return;
        }
      }
    }

    onTimeUpdate(globalTime);
    syncBgAudio(globalTime, !video.paused);
  }, [activeClipIndex, activeClipOffset, keptGlobalRanges, onTimeUpdate, syncBgAudio]);

  const handleEnded = useCallback(() => {
    if (!activeClipOffset) return;
    const nextClipIndex = activeClipIndex + 1;
    if (nextClipIndex < clipOffsets.length) {
      const nextClip = clipOffsets[nextClipIndex];
      pendingSeekRef.current = { localTime: 0, autoPlay: true };
      onTimeUpdate(nextClip.globalStart);
      syncBgAudio(nextClip.globalStart, true);
    } else {
      setPlaying(false);
      syncBgAudio(totalDuration, false);
    }
  }, [activeClipIndex, activeClipOffset, clipOffsets, onTimeUpdate, syncBgAudio, totalDuration]);

  const restart = useCallback(() => {
    const firstStart = keptGlobalRanges[0]?.start ?? 0;
    seekGlobal(firstStart);
  }, [keptGlobalRanges, seekGlobal]);

  const toggleMute = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    video.muted = !video.muted;
    setMuted(video.muted);
    if (bgAudioRef.current) {
      bgAudioRef.current.muted = video.muted;
    }
  }, []);

  // Keyboard shortcuts: Space for play/pause, Left/Right arrows to nudge
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (e.code === "Space") {
        e.preventDefault();
        togglePlay();
      } else if (e.code === "ArrowLeft") {
        e.preventDefault();
        seekGlobal(currentTime - (e.shiftKey ? 1 : 0.1));
      } else if (e.code === "ArrowRight") {
        e.preventDefault();
        seekGlobal(currentTime + (e.shiftKey ? 1 : 0.1));
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [currentTime, seekGlobal, togglePlay]);

  // Compute live CSS fade opacity for WYSIWYG transition preview
  const videoFadeOpacity = useMemo(() => {
    let op = 1;
    if (
      transitions.fadeInDuration > 0 &&
      currentTime < transitions.fadeInDuration
    ) {
      op = Math.min(op, Math.max(0, currentTime / transitions.fadeInDuration));
    }
    if (
      transitions.fadeOutDuration > 0 &&
      totalDuration > 0 &&
      currentTime > totalDuration - transitions.fadeOutDuration
    ) {
      const remaining = Math.max(0, totalDuration - currentTime);
      op = Math.min(op, remaining / transitions.fadeOutDuration);
    }
    return op;
  }, [
    currentTime,
    totalDuration,
    transitions.fadeInDuration,
    transitions.fadeOutDuration,
  ]);

  // Active captions at current playhead
  const activeCaptions = useMemo(
    () =>
      textOverlays.filter(
        (c) =>
          c.text.trim().length > 0 &&
          currentTime >= c.startTime &&
          currentTime <= c.endTime
      ),
    [textOverlays, currentTime]
  );

  const formatTime = (seconds: number) => {
    const safe = Math.max(0, isFinite(seconds) ? seconds : 0);
    const m = Math.floor(safe / 60);
    const s = Math.floor(safe % 60);
    const ms = Math.floor((safe % 1) * 100);
    return `${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}.${ms.toString().padStart(2, "0")}`;
  };

  const watermarkPosClass: Record<WatermarkOverlay["position"], string> = {
    "top-left": "top-3 left-3",
    "top-right": "top-3 right-3",
    "bottom-left": "bottom-3 left-3",
    "bottom-right": "bottom-3 right-3",
  };

  if (!activeClipUrl) {
    return (
      <div className="flex-1 flex items-center justify-center bg-surface rounded-lg border border-border">
        <p className="text-muted text-sm">No video loaded</p>
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col bg-surface rounded-lg border border-border overflow-hidden min-h-0">
      <div className="flex-1 relative flex items-center justify-center bg-black min-h-0 overflow-hidden">
        <video
          ref={videoRef}
          src={activeClipUrl}
          className="max-w-full max-h-full object-contain transition-opacity duration-75"
          style={{ opacity: videoFadeOpacity }}
          onTimeUpdate={handleTimeUpdate}
          onLoadedData={handleLoadedData}
          onEnded={handleEnded}
          onClick={togglePlay}
          playsInline
        />

        {/* Hidden background audio track for live preview */}
        {audioOverlay && (
          <audio ref={bgAudioRef} src={audioOverlay.url} loop preload="auto" />
        )}

        {/* Live Watermark preview */}
        {watermark.enabled && (watermark.imageUrl || watermark.text.trim()) && (
          <div
            className={`absolute pointer-events-none select-none ${watermarkPosClass[watermark.position]}`}
            style={{ opacity: watermark.opacity }}
          >
            {watermark.imageUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={watermark.imageUrl}
                alt="Watermark"
                className="max-h-12 max-w-36 object-contain drop-shadow"
              />
            ) : (
              <span className="text-white text-sm font-semibold drop-shadow-[0_2px_4px_rgba(0,0,0,0.9)]">
                {watermark.text}
              </span>
            )}
          </div>
        )}

        {/* Live Text Captions preview */}
        {activeCaptions.map((cap) => {
          const posClass =
            cap.position === "top"
              ? "top-[12%]"
              : cap.position === "center"
                ? "top-1/2 -translate-y-1/2"
                : "bottom-[12%]";
          return (
            <div
              key={cap.id}
              className={`absolute left-1/2 -translate-x-1/2 pointer-events-none select-none px-3 py-1 rounded bg-black/55 text-center max-w-[85%] whitespace-pre-wrap font-bold drop-shadow ${posClass}`}
              style={{
                color: cap.color || "#ffffff",
                fontSize: `${Math.max(12, Math.round(cap.fontSize * 0.55))}px`,
              }}
            >
              {cap.text}
            </div>
          );
        })}

        {/* Multi-clip indicator badge */}
        {clips.length > 1 && activeClipOffset && (
          <div className="absolute top-2 left-2 px-2 py-0.5 rounded bg-black/65 text-[10px] font-mono text-white/90 pointer-events-none">
            Clip {activeClipIndex + 1}/{clips.length}:{" "}
            {activeClipOffset.clip.name}
          </div>
        )}
      </div>

      <div className="flex items-center gap-3 px-4 py-2 bg-surface border-t border-border shrink-0">
        <button
          onClick={restart}
          className="p-1.5 rounded hover:bg-surface-alt transition-colors"
          aria-label="Restart"
          title="Jump to start"
        >
          <SkipBack size={16} />
        </button>
        <button
          onClick={togglePlay}
          className="p-1.5 rounded hover:bg-surface-alt transition-colors"
          aria-label={playing ? "Pause" : "Play"}
          title="Play / Pause (Space)"
        >
          {playing ? <Pause size={18} /> : <Play size={18} />}
        </button>
        <button
          onClick={toggleMute}
          className="p-1.5 rounded hover:bg-surface-alt transition-colors"
          aria-label={muted ? "Unmute" : "Mute"}
        >
          {muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
        </button>

        <span className="text-[11px] text-muted hidden sm:inline">
          Space: Play &middot; &larr;/&rarr;: Seek
        </span>

        <span className="text-xs font-mono text-muted ml-auto">
          {formatTime(currentTime)} / {formatTime(totalDuration)}
        </span>
      </div>
    </div>
  );
}
