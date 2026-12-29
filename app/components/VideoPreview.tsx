"use client";

import { useRef, useEffect, useCallback, useState, useMemo } from "react";
import { Play, Pause, SkipBack, Volume2, VolumeX } from "lucide-react";
import {
  DEFAULT_CLIP_ADJUSTMENTS,
  getSegments,
  mapGlobalTimeToKeptTime,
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

function computeAudioFadeGain(
  keptTime: number,
  totalKeptDuration: number,
  transitions: TransitionSettings
): number {
  let gain = 1;
  if (
    transitions.audioFadeIn &&
    transitions.fadeInDuration > 0 &&
    keptTime < transitions.fadeInDuration
  ) {
    gain = Math.min(gain, Math.max(0, keptTime / transitions.fadeInDuration));
  }
  if (
    transitions.audioFadeOut &&
    transitions.fadeOutDuration > 0 &&
    totalKeptDuration > 0 &&
    keptTime > totalKeptDuration - transitions.fadeOutDuration
  ) {
    const remaining = Math.max(0, totalKeptDuration - keptTime);
    gain = Math.min(gain, remaining / transitions.fadeOutDuration);
  }
  return Math.max(0, Math.min(1, gain));
}

function computeDynamicDuckGain(
  clip: Clip | null,
  localTime: number,
  audioOverlay: AudioOverlay
): number {
  if (!audioOverlay.ducking) return 1;
  if (!clip || clip.waveform.length === 0 || clip.duration <= 0) return 1;

  // Respect per-clip mute & volume before threshold detection to match FFmpeg sidechaincompress
  const clipGain = clip.adjustments.muted
    ? 0
    : Math.max(0, Math.min(1, clip.adjustments.volume));
  if (clipGain <= 0) return 1;

  const idx = Math.min(
    clip.waveform.length - 1,
    Math.max(0, Math.floor((localTime / clip.duration) * clip.waveform.length))
  );
  const prev = clip.waveform[Math.max(0, idx - 1)] ?? 0;
  const curr = clip.waveform[idx] ?? 0;
  const next = clip.waveform[Math.min(clip.waveform.length - 1, idx + 1)] ?? 0;
  const level = ((prev + curr * 2 + next) / 4) * clipGain;

  const THRESHOLD = 0.05;
  if (level <= THRESHOLD) return 1;

  const over = (level - THRESHOLD) / (1 - THRESHOLD);
  const ratio = 1 + audioOverlay.duckAmount * 14;
  const attenuation = 1 / (1 + over * (ratio - 1) * 0.5);
  return Math.max(1 - audioOverlay.duckAmount * 0.85, Math.min(1, attenuation));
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
  const containerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const bgAudioRef = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [containerSize, setContainerSize] = useState({ width: 0, height: 0 });

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const { width, height } = entry.contentRect;
      setContainerSize({ width, height });
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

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
  const activeAdj =
    activeClipOffset?.clip.adjustments ?? DEFAULT_CLIP_ADJUSTMENTS;

  const pendingSeekRef = useRef<{
    localTime: number;
    autoPlay: boolean;
  } | null>(null);

  const activeClipUrl = activeClipOffset?.clip.url ?? null;
  const isQuarterTurn = activeAdj.rotation === 90 || activeAdj.rotation === 270;

  const videoRect = useMemo(() => {
    const cw = containerSize.width;
    const ch = containerSize.height;
    if (cw <= 0 || ch <= 0) return null;
    const rawW = activeClipOffset?.clip.width || 16;
    const rawH = activeClipOffset?.clip.height || 9;
    let videoAspect = isQuarterTurn ? rawH / rawW : rawW / rawH;
    if (activeAdj.aspectRatio === "16:9") videoAspect = 16 / 9;
    else if (activeAdj.aspectRatio === "9:16") videoAspect = 9 / 16;
    else if (activeAdj.aspectRatio === "1:1") videoAspect = 1;

    const containerAspect = cw / ch;
    if (videoAspect > containerAspect) {
      return { width: cw, height: cw / videoAspect };
    }
    return { width: ch * videoAspect, height: ch };
  }, [
    activeAdj.aspectRatio,
    activeClipOffset?.clip.height,
    activeClipOffset?.clip.width,
    containerSize.height,
    containerSize.width,
    isQuarterTurn,
  ]);

  // Speed-weighted global kept ranges shared across fades, audio sync, and segment skipping
  const keptGlobalRanges = useMemo(() => {
    const ranges: {
      start: number;
      end: number;
      speed: number;
      clipIndex: number;
      clipStart: number;
    }[] = [];
    clipOffsets.forEach((info, clipIndex) => {
      const segs = getSegments(
        info.clip.duration,
        info.clip.cuts,
        info.clip.removedSegments
      );
      const speed = Math.max(0.5, Math.min(2, info.clip.adjustments.speed));
      for (const seg of segs) {
        if (seg.kept) {
          ranges.push({
            start: info.globalStart + seg.start,
            end: info.globalStart + seg.end,
            speed,
            clipIndex,
            clipStart: info.globalStart,
          });
        }
      }
    });
    return ranges;
  }, [clipOffsets]);

  const totalKeptDuration = useMemo(
    () =>
      keptGlobalRanges.reduce(
        (acc, r) => acc + (r.end - r.start) / r.speed,
        0
      ),
    [keptGlobalRanges]
  );

  const keptCurrentTime = useMemo(
    () => mapGlobalTimeToKeptTime(currentTime, keptGlobalRanges),
    [currentTime, keptGlobalRanges]
  );

  const syncAudioState = useCallback(
    (
      globalTime: number,
      shouldPlay: boolean,
      clipOffsetOverride?: ClipOffset | null
    ) => {
      const targetOffset = clipOffsetOverride ?? activeClipOffset;
      const targetAdj =
        targetOffset?.clip.adjustments ?? DEFAULT_CLIP_ADJUSTMENTS;
      const keptTime = mapGlobalTimeToKeptTime(globalTime, keptGlobalRanges);
      const fadeGain = computeAudioFadeGain(
        keptTime,
        totalKeptDuration,
        transitions
      );

      const video = videoRef.current;
      if (video) {
        if (Math.abs(video.playbackRate - targetAdj.speed) > 0.01) {
          video.playbackRate = targetAdj.speed;
        }
        const clipVol = targetAdj.muted
          ? 0
          : Math.max(0, Math.min(1, targetAdj.volume));
        video.volume = muted ? 0 : Math.max(0, Math.min(1, clipVol * fadeGain));
      }

      const audio = bgAudioRef.current;
      if (!audio || !audioOverlay) return;

      const audioStart = audioOverlay.startTime ?? 0;
      const audioEnd = audioOverlay.endTime ?? totalDuration;
      const withinAudioWindow =
        globalTime >= audioStart - 0.05 && globalTime <= audioEnd + 0.05;

      if (!withinAudioWindow) {
        if (!audio.paused) audio.pause();
        return;
      }

      const localTime = targetOffset
        ? Math.max(0, globalTime - targetOffset.globalStart)
        : 0;
      const duckGain = computeDynamicDuckGain(
        targetOffset?.clip ?? null,
        localTime,
        audioOverlay
      );

      audio.volume = muted
        ? 0
        : Math.max(0, Math.min(1, audioOverlay.volume * duckGain * fadeGain));

      const keptAudioStart = mapGlobalTimeToKeptTime(
        audioStart,
        keptGlobalRanges
      );
      const audioElapsed = Math.max(0, keptTime - keptAudioStart);
      if (audio.duration && isFinite(audio.duration) && audio.duration > 0) {
        const target = audioElapsed % audio.duration;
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
    [
      activeClipOffset,
      audioOverlay,
      keptGlobalRanges,
      muted,
      totalDuration,
      totalKeptDuration,
      transitions,
    ]
  );

  useEffect(() => {
    syncAudioState(currentTime, playing);
  }, [currentTime, playing, syncAudioState]);

  const clipListKey = clips.map((c) => c.id).join("|");
  const prevClipListKeyRef = useRef(clipListKey);
  const currentTimeRef = useRef(currentTime);
  useEffect(() => {
    currentTimeRef.current = currentTime;
  }, [currentTime]);

  useEffect(() => {
    if (prevClipListKeyRef.current === clipListKey) return;
    prevClipListKeyRef.current = clipListKey;

    const video = videoRef.current;
    if (!video || !activeClipOffset) return;

    const clampedGlobal = Math.max(
      0,
      Math.min(currentTimeRef.current, totalDuration)
    );
    const expectedLocal = Math.max(
      0,
      Math.min(
        clampedGlobal - activeClipOffset.globalStart,
        activeClipOffset.clip.duration
      )
    );

    if (video.readyState >= 1) {
      if (Math.abs(video.currentTime - expectedLocal) > 0.05) {
        video.currentTime = expectedLocal;
      }
    } else {
      pendingSeekRef.current = {
        localTime: expectedLocal,
        autoPlay: !video.paused,
      };
    }
  }, [activeClipOffset, clipListKey, totalDuration]);

  const seekGlobal = useCallback(
    (targetGlobalTime: number, autoPlayOverride?: boolean): boolean => {
      const clamped = Math.max(0, Math.min(targetGlobalTime, totalDuration));
      onTimeUpdate(clamped);

      const targetInfo =
        clipOffsets.find(
          (info, i) =>
            clamped >= info.globalStart &&
            (clamped < info.globalEnd || i === clipOffsets.length - 1)
        ) ?? clipOffsets[0];

      if (!targetInfo) return false;
      const localTime = Math.max(
        0,
        Math.min(clamped - targetInfo.globalStart, targetInfo.clip.duration)
      );

      const video = videoRef.current;
      if (!video) return false;

      const shouldAutoPlay =
        autoPlayOverride !== undefined ? autoPlayOverride : !video.paused;

      const sameClip =
        activeClipOffset !== null &&
        targetInfo.clip.id === activeClipOffset.clip.id;

      if (sameClip) {
        video.currentTime = localTime;
      } else {
        pendingSeekRef.current = { localTime, autoPlay: shouldAutoPlay };
      }
      syncAudioState(clamped, shouldAutoPlay, targetInfo);
      return sameClip;
    },
    [activeClipOffset, clipOffsets, onTimeUpdate, syncAudioState, totalDuration]
  );

  useEffect(() => {
    onRegisterSeek((t: number) => {
      seekGlobal(t);
    });
  }, [onRegisterSeek, seekGlobal]);

  const handleLoadedData = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    video.playbackRate = activeAdj.speed;
    if (!pendingSeekRef.current) return;
    const { localTime, autoPlay } = pendingSeekRef.current;
    pendingSeekRef.current = null;
    video.currentTime = localTime;
    if (autoPlay) {
      video.play().catch(() => {});
      setPlaying(true);
    }
  }, [activeAdj.speed]);

  const togglePlay = useCallback(() => {
    const video = videoRef.current;
    if (!video || !activeClipOffset) return;
    if (video.paused) {
      const inKept = keptGlobalRanges.some(
        (r) => currentTime >= r.start - 0.02 && currentTime < r.end - 0.02
      );
      if (!inKept && keptGlobalRanges.length > 0) {
        const nextRange =
          keptGlobalRanges.find((r) => r.start > currentTime) ??
          keptGlobalRanges[0];
        const sameClip = seekGlobal(nextRange.start, true);
        setPlaying(true);
        if (sameClip) {
          video.play().catch(() => {});
        }
        return;
      }
      video.play().catch(() => {});
      setPlaying(true);
      syncAudioState(currentTime, true);
    } else {
      video.pause();
      setPlaying(false);
      syncAudioState(currentTime, false);
    }
  }, [
    activeClipOffset,
    currentTime,
    keptGlobalRanges,
    seekGlobal,
    syncAudioState,
  ]);

  const handleTimeUpdate = useCallback(() => {
    const video = videoRef.current;
    if (!video || !activeClipOffset) return;

    const globalTime = activeClipOffset.globalStart + video.currentTime;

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
          syncAudioState(nextRange.start, true);
          return;
        } else {
          video.pause();
          setPlaying(false);
          syncAudioState(globalTime, false);
          return;
        }
      }
    }

    onTimeUpdate(globalTime);
    syncAudioState(globalTime, !video.paused);
  }, [
    activeClipIndex,
    activeClipOffset,
    keptGlobalRanges,
    onTimeUpdate,
    syncAudioState,
  ]);

  const handleEnded = useCallback(() => {
    if (!activeClipOffset) return;
    const nextClipIndex = activeClipIndex + 1;
    if (nextClipIndex < clipOffsets.length) {
      const nextClip = clipOffsets[nextClipIndex];
      pendingSeekRef.current = { localTime: 0, autoPlay: true };
      onTimeUpdate(nextClip.globalStart);
      syncAudioState(nextClip.globalStart, true, nextClip);
    } else {
      setPlaying(false);
      syncAudioState(totalDuration, false);
    }
  }, [
    activeClipIndex,
    activeClipOffset,
    clipOffsets,
    onTimeUpdate,
    syncAudioState,
    totalDuration,
  ]);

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

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (target) {
        const tag = target.tagName;
        if (
          tag === "INPUT" ||
          tag === "TEXTAREA" ||
          tag === "SELECT" ||
          tag === "BUTTON" ||
          tag === "A" ||
          tag === "SUMMARY" ||
          target.isContentEditable ||
          target.closest(
            'button, a, input, textarea, select, [role="button"], [role="slider"], [contenteditable="true"]'
          )
        ) {
          return;
        }
      }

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

  const videoFadeOpacity = useMemo(() => {
    let op = 1;
    if (
      transitions.fadeInDuration > 0 &&
      keptCurrentTime < transitions.fadeInDuration
    ) {
      op = Math.min(
        op,
        Math.max(0, keptCurrentTime / transitions.fadeInDuration)
      );
    }
    if (
      transitions.fadeOutDuration > 0 &&
      totalKeptDuration > 0 &&
      keptCurrentTime > totalKeptDuration - transitions.fadeOutDuration
    ) {
      const remaining = Math.max(0, totalKeptDuration - keptCurrentTime);
      op = Math.min(op, remaining / transitions.fadeOutDuration);
    }
    return op;
  }, [
    keptCurrentTime,
    totalKeptDuration,
    transitions.fadeInDuration,
    transitions.fadeOutDuration,
  ]);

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
    "top-left": "top-[4%] left-[4%]",
    "top-right": "top-[4%] right-[4%]",
    "bottom-left": "bottom-[4%] left-[4%]",
    "bottom-right": "bottom-[4%] right-[4%]",
  };

  // CSS transforms apply right-to-left: put flips BEFORE rotate so rotation happens first,
  // matching FFmpeg's transpose -> hflip/vflip order.
  const videoTransform = useMemo(() => {
    const parts: string[] = [];
    if (activeAdj.flipH) parts.push("scaleX(-1)");
    if (activeAdj.flipV) parts.push("scaleY(-1)");
    if (activeAdj.rotation !== 0) parts.push(`rotate(${activeAdj.rotation}deg)`);
    return parts.length > 0 ? parts.join(" ") : undefined;
  }, [activeAdj.flipH, activeAdj.flipV, activeAdj.rotation]);

  if (!activeClipUrl) {
    return (
      <div className="flex-1 flex items-center justify-center bg-surface rounded-lg border border-border">
        <p className="text-muted text-sm">No video loaded</p>
      </div>
    );
  }

  const renderedHeight = videoRect?.height ?? 360;
  const isCropped = activeAdj.aspectRatio !== "original";

  // For 90°/270° rotation, swap pre-transform width/height and disable flex shrink/max-width
  // so the rotated frame fills videoRect edge-to-edge just like FFmpeg transpose.
  const videoInlineStyle: React.CSSProperties = {
    opacity: videoFadeOpacity,
    transform: videoTransform,
    ...(isQuarterTurn && videoRect
      ? {
          width: `${videoRect.height}px`,
          height: `${videoRect.width}px`,
          maxWidth: "none",
          maxHeight: "none",
        }
      : {}),
  };

  return (
    <div className="flex-1 flex flex-col bg-surface rounded-lg border border-border overflow-hidden min-h-0">
      <div
        ref={containerRef}
        className="flex-1 relative flex items-center justify-center bg-black min-h-0 overflow-hidden"
      >
        <div
          className="relative flex items-center justify-center overflow-hidden"
          style={
            videoRect
              ? { width: `${videoRect.width}px`, height: `${videoRect.height}px` }
              : { width: "100%", height: "100%" }
          }
        >
          <video
            ref={videoRef}
            src={activeClipUrl}
            className={`transition-opacity duration-75 ${
              isQuarterTurn ? "shrink-0" : "w-full h-full"
            } ${isCropped ? "object-cover" : "object-contain"}`}
            style={videoInlineStyle}
            onTimeUpdate={handleTimeUpdate}
            onLoadedData={handleLoadedData}
            onEnded={handleEnded}
            onClick={togglePlay}
            playsInline
          />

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
                  style={{
                    maxWidth: videoRect
                      ? `${Math.round(videoRect.width * 0.22)}px`
                      : "22%",
                  }}
                  className="max-h-16 object-contain drop-shadow"
                />
              ) : (
                <span
                  className="text-white font-semibold drop-shadow-[0_2px_4px_rgba(0,0,0,0.9)] whitespace-nowrap"
                  style={{
                    fontSize: `${Math.max(10, Math.round(renderedHeight * 0.036))}px`,
                  }}
                >
                  {watermark.text}
                </span>
              )}
            </div>
          )}

          {activeCaptions.map((cap) => {
            const posClass =
              cap.position === "top"
                ? "top-[14%] -translate-y-1/2"
                : cap.position === "center"
                  ? "top-1/2 -translate-y-1/2"
                  : "top-[85%] -translate-y-1/2";
            return (
              <div
                key={cap.id}
                className={`absolute left-1/2 -translate-x-1/2 pointer-events-none select-none px-3 py-1 rounded bg-black/55 text-center max-w-[90%] whitespace-pre-wrap font-bold drop-shadow ${posClass}`}
                style={{
                  color: cap.color || "#ffffff",
                  fontSize: `${Math.max(10, Math.round((cap.fontSize / 720) * renderedHeight))}px`,
                }}
              >
                {cap.text}
              </div>
            );
          })}
        </div>

        {audioOverlay && (
          <audio ref={bgAudioRef} src={audioOverlay.url} loop preload="auto" />
        )}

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
          Space: Play &middot; &larr;/&rarr;: Seek &middot; Ctrl+Z/Y: Undo/Redo
        </span>

        <span className="text-xs font-mono text-muted ml-auto">
          {formatTime(currentTime)} / {formatTime(totalDuration)}
        </span>
      </div>
    </div>
  );
}
