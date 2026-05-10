"use client";

import { useRef, useEffect, useCallback, useState } from "react";
import { Play, Pause, SkipBack, Volume2, VolumeX } from "lucide-react";

interface VideoPreviewProps {
  videoUrl: string | null;
  currentTime: number;
  onTimeUpdate: (time: number) => void;
  onDurationChange: (duration: number) => void;
  onVideoRef: (ref: HTMLVideoElement | null) => void;
}

export default function VideoPreview({
  videoUrl,
  currentTime,
  onTimeUpdate,
  onDurationChange,
  onVideoRef,
}: VideoPreviewProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [duration, setDuration] = useState(0);

  useEffect(() => {
    onVideoRef(videoRef.current);
  }, [videoUrl, onVideoRef]);

  const togglePlay = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      video.play();
      setPlaying(true);
    } else {
      video.pause();
      setPlaying(false);
    }
  }, []);

  const handleTimeUpdate = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    onTimeUpdate(video.currentTime);
  }, [onTimeUpdate]);

  const handleDurationChange = useCallback(() => {
    const video = videoRef.current;
    if (!video || !isFinite(video.duration)) return;
    setDuration(video.duration);
    onDurationChange(video.duration);
  }, [onDurationChange]);

  const restart = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    video.currentTime = 0;
    onTimeUpdate(0);
  }, [onTimeUpdate]);

  const toggleMute = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    video.muted = !video.muted;
    setMuted(video.muted);
  }, []);

  const formatTime = (seconds: number) => {
    const m = Math.floor(seconds / 60);
    const s = Math.floor(seconds % 60);
    const ms = Math.floor((seconds % 1) * 100);
    return `${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}.${ms.toString().padStart(2, "0")}`;
  };

  if (!videoUrl) {
    return (
      <div className="flex-1 flex items-center justify-center bg-surface rounded-lg border border-border">
        <p className="text-muted text-sm">No video loaded</p>
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col bg-surface rounded-lg border border-border overflow-hidden">
      <div className="flex-1 flex items-center justify-center bg-black min-h-0">
        <video
          ref={videoRef}
          src={videoUrl}
          className="max-w-full max-h-full object-contain"
          onTimeUpdate={handleTimeUpdate}
          onLoadedMetadata={handleDurationChange}
          onEnded={() => setPlaying(false)}
          playsInline
        />
      </div>

      <div className="flex items-center gap-3 px-4 py-2 bg-surface border-t border-border">
        <button onClick={restart} className="p-1.5 rounded hover:bg-surface-alt transition-colors" aria-label="Restart">
          <SkipBack size={16} />
        </button>
        <button onClick={togglePlay} className="p-1.5 rounded hover:bg-surface-alt transition-colors" aria-label={playing ? "Pause" : "Play"}>
          {playing ? <Pause size={18} /> : <Play size={18} />}
        </button>
        <button onClick={toggleMute} className="p-1.5 rounded hover:bg-surface-alt transition-colors" aria-label={muted ? "Unmute" : "Mute"}>
          {muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
        </button>

        <span className="text-xs font-mono text-muted ml-auto">
          {formatTime(currentTime)} / {formatTime(duration)}
        </span>
      </div>
    </div>
  );
}
