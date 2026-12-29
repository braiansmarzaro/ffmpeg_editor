"use client";

import { useState, useRef } from "react";
import {
  FileVideo,
  Clock,
  Maximize2,
  Film,
  Scissors,
  Sliders,
  Sparkles,
  Music,
  Type,
  Stamp,
  Plus,
  Trash2,
  AlertTriangle,
  Upload,
  RotateCw,
  FlipHorizontal2,
  FlipVertical2,
  Volume2,
  VolumeX,
  Gauge,
  Settings2,
} from "lucide-react";
import {
  DEFAULT_CLIP_ADJUSTMENTS,
  hasClipAdjustments,
  LARGE_FILE_THRESHOLD_BYTES,
  type AspectRatioPreset,
  type AudioOverlay,
  type CaptionPosition,
  type Clip,
  type ClipAdjustments,
  type ClipRotation,
  type ExportFormat,
  type ExportMode,
  type ExportPreset,
  type ExportQuality,
  type ExportResolution,
  type TextOverlay,
  type TransitionSettings,
  type WatermarkOverlay,
  type WatermarkPosition,
} from "../types/editor";
import { formatTimeMs } from "../utils/mediaAnalysis";

interface ClipPropertiesProps {
  clips: Clip[];
  activeClip: Clip | null;
  totalDuration: number;
  cutCount: number;
  keptSegmentCount: number;
  outputDuration: number;
  currentTime: number;
  exportMode: ExportMode;
  autoReencode: boolean;
  exportPreset: ExportPreset;
  onExportPresetChange: (preset: ExportPreset) => void;
  onClipAdjustmentsChange: (
    clipId: string,
    adjustments: ClipAdjustments
  ) => void;
  transitions: TransitionSettings;
  onTransitionsChange: (t: TransitionSettings) => void;
  audioOverlay: AudioOverlay | null;
  onAudioOverlayChange: (a: AudioOverlay | null) => void;
  textOverlays: TextOverlay[];
  onTextOverlaysChange: (list: TextOverlay[]) => void;
  watermark: WatermarkOverlay;
  onWatermarkChange: (w: WatermarkOverlay) => void;
}

export default function ClipProperties({
  clips,
  activeClip,
  totalDuration,
  cutCount,
  keptSegmentCount,
  outputDuration,
  currentTime,
  exportMode,
  autoReencode,
  exportPreset,
  onExportPresetChange,
  onClipAdjustmentsChange,
  transitions,
  onTransitionsChange,
  audioOverlay,
  onAudioOverlayChange,
  textOverlays,
  onTextOverlaysChange,
  watermark,
  onWatermarkChange,
}: ClipPropertiesProps) {
  const [tab, setTab] = useState<"properties" | "effects">("properties");
  const audioInputRef = useRef<HTMLInputElement>(null);
  const wmImageInputRef = useRef<HTMLInputElement>(null);

  const formatTimeShort = (seconds: number) => {
    const safe = Math.max(0, isFinite(seconds) ? seconds : 0);
    const m = Math.floor(safe / 60);
    const s = Math.floor(safe % 60);
    return `${m}m ${s}s`;
  };

  const formatFileSize = (bytes: number) => {
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  const handleAudioFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    onAudioOverlayChange({
      file,
      name: file.name,
      url: URL.createObjectURL(file),
      volume: 0.4,
      ducking: true,
      duckAmount: 0.5,
      startTime: 0,
      endTime: null,
    });
    e.target.value = "";
  };

  const handleWatermarkImage = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    onWatermarkChange({
      ...watermark,
      enabled: true,
      imageFile: file,
      imageUrl: URL.createObjectURL(file),
    });
    e.target.value = "";
  };

  const addCaption = () => {
    const start = Math.max(
      0,
      Math.min(currentTime, Math.max(0, totalDuration - 0.5))
    );
    const end = Math.min(totalDuration || 5, start + 3);
    const newCaption: TextOverlay = {
      id: `cap-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      text: "New Caption",
      startTime: Number(start.toFixed(2)),
      endTime: Number(Math.max(start + 0.5, end).toFixed(2)),
      position: "bottom",
      fontSize: 36,
      color: "#ffffff",
    };
    onTextOverlaysChange([...textOverlays, newCaption]);
  };

  const updateCaption = (id: string, patch: Partial<TextOverlay>) => {
    onTextOverlaysChange(
      textOverlays.map((c) => (c.id === id ? { ...c, ...patch } : c))
    );
  };

  const removeCaption = (id: string) => {
    onTextOverlaysChange(textOverlays.filter((c) => c.id !== id));
  };

  const totalSize = clips.reduce((acc, c) => acc + c.file.size, 0);
  const hasLargeFile = clips.some(
    (c) => c.file.size > LARGE_FILE_THRESHOLD_BYTES
  );

  if (clips.length === 0) {
    return (
      <aside className="w-72 bg-surface border-l border-border p-4 flex flex-col shrink-0">
        <h2 className="text-sm font-semibold mb-4">Inspector</h2>
        <p className="text-xs text-muted">No clip loaded</p>
      </aside>
    );
  }

  const adj = activeClip?.adjustments ?? DEFAULT_CLIP_ADJUSTMENTS;
  const clipAdjusted = activeClip ? hasClipAdjustments(adj) : false;

  const updateAdj = (patch: Partial<ClipAdjustments>) => {
    if (!activeClip) return;
    onClipAdjustmentsChange(activeClip.id, { ...adj, ...patch });
  };

  const rotateNext = () => {
    const next = (((adj.rotation + 90) % 360) as ClipRotation);
    updateAdj({ rotation: next });
  };

  return (
    <aside className="w-72 bg-surface border-l border-border flex flex-col shrink-0 min-h-0">
      {/* Tabs */}
      <div className="flex border-b border-border shrink-0">
        <button
          onClick={() => setTab("properties")}
          className={`flex-1 flex items-center justify-center gap-1.5 py-2.5 text-xs font-medium border-b-2 transition-colors ${
            tab === "properties"
              ? "border-accent text-accent"
              : "border-transparent text-muted hover:text-foreground"
          }`}
        >
          <Sliders size={13} />
          <span>Properties</span>
        </button>
        <button
          onClick={() => setTab("effects")}
          className={`flex-1 flex items-center justify-center gap-1.5 py-2.5 text-xs font-medium border-b-2 transition-colors ${
            tab === "effects"
              ? "border-accent text-accent"
              : "border-transparent text-muted hover:text-foreground"
          }`}
        >
          <Sparkles size={13} />
          <span>Effects</span>
        </button>
      </div>

      {/* Tab Body */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {tab === "properties" ? (
          <div className="space-y-4">
            {hasLargeFile && (
              <div className="flex items-start gap-2 p-2.5 rounded-lg bg-amber-500/15 border border-amber-500/30 text-amber-500 text-[11px]">
                <AlertTriangle size={14} className="shrink-0 mt-0.5" />
                <span>
                  A clip exceeds 500 MB. Browser memory limits may affect
                  export speed.
                </span>
              </div>
            )}

            {/* Clip Metadata */}
            <div className="space-y-2.5">
              {activeClip && (
                <>
                  <PropertyRow
                    icon={<FileVideo size={14} />}
                    label={clips.length > 1 ? "Selected Clip" : "File"}
                    value={activeClip.name}
                  />
                  <PropertyRow
                    icon={<Film size={14} />}
                    label={clips.length > 1 ? "Total Size" : "Size"}
                    value={formatFileSize(
                      clips.length > 1 ? totalSize : activeClip.file.size
                    )}
                  />
                  <PropertyRow
                    icon={<Clock size={14} />}
                    label="Timeline Duration"
                    value={formatTimeShort(totalDuration)}
                  />
                  <PropertyRow
                    icon={<Maximize2 size={14} />}
                    label="Resolution"
                    value={
                      activeClip.width > 0
                        ? `${activeClip.width} × ${activeClip.height}`
                        : "—"
                    }
                  />
                </>
              )}

              {clips.length > 1 && (
                <PropertyRow
                  icon={<Film size={14} />}
                  label="Clips on Timeline"
                  value={`${clips.length} clips`}
                />
              )}

              {cutCount > 0 && (
                <>
                  <PropertyRow
                    icon={<Scissors size={14} />}
                    label="Cuts / Kept"
                    value={`${cutCount} cuts · ${keptSegmentCount} kept`}
                  />
                  <PropertyRow
                    icon={<Clock size={14} />}
                    label="Output duration"
                    value={formatTimeMs(outputDuration)}
                  />
                </>
              )}
            </div>

            {/* Per-Clip Adjustments */}
            {activeClip && (
              <section className="pt-3 border-t border-border space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 text-xs font-semibold">
                    <Gauge size={13} className="text-accent" />
                    <span>Clip Adjustments</span>
                  </div>
                  {clipAdjusted && (
                    <button
                      onClick={() =>
                        onClipAdjustmentsChange(
                          activeClip.id,
                          DEFAULT_CLIP_ADJUSTMENTS
                        )
                      }
                      className="text-[10px] text-accent hover:underline"
                    >
                      Reset
                    </button>
                  )}
                </div>

                <div className="space-y-2.5 bg-surface-alt/50 p-2.5 rounded-lg border border-border">
                  {/* Speed */}
                  <div>
                    <div className="flex justify-between text-[11px] mb-1">
                      <span className="text-muted">Playback Speed</span>
                      <span className="font-mono">{adj.speed.toFixed(1)}x</span>
                    </div>
                    <input
                      type="range"
                      aria-label="Playback speed"
                      min={0.5}
                      max={2}
                      step={0.1}
                      value={adj.speed}
                      onChange={(e) =>
                        updateAdj({ speed: parseFloat(e.target.value) })
                      }
                      className="w-full h-1 bg-border rounded-lg appearance-none cursor-pointer"
                    />
                  </div>

                  {/* Per-clip Volume & Mute */}
                  <div>
                    <div className="flex items-center justify-between text-[11px] mb-1">
                      <span className="text-muted">Clip Volume</span>
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono">
                          {adj.muted
                            ? "Muted"
                            : `${Math.round(adj.volume * 100)}%`}
                        </span>
                        <button
                          onClick={() => updateAdj({ muted: !adj.muted })}
                          className={`p-0.5 rounded transition-colors ${
                            adj.muted
                              ? "text-danger bg-danger/15"
                              : "text-muted hover:text-foreground"
                          }`}
                          title={adj.muted ? "Unmute clip" : "Mute clip"}
                        >
                          {adj.muted ? (
                            <VolumeX size={12} />
                          ) : (
                            <Volume2 size={12} />
                          )}
                        </button>
                      </div>
                    </div>
                    <input
                      type="range"
                      aria-label="Clip volume"
                      min={0}
                      max={1}
                      step={0.05}
                      disabled={adj.muted}
                      value={Math.min(1, adj.volume)}
                      onChange={(e) =>
                        updateAdj({ volume: parseFloat(e.target.value) })
                      }
                      className="w-full h-1 bg-border rounded-lg appearance-none cursor-pointer disabled:opacity-40"
                    />
                  </div>

                  {/* Aspect Ratio / Crop */}
                  <div>
                    <p className="text-[11px] text-muted mb-1">
                      Crop / Aspect Ratio
                    </p>
                    <div className="grid grid-cols-4 gap-1">
                      {(["original", "16:9", "9:16", "1:1"] as AspectRatioPreset[]).map(
                        (ratio) => (
                          <button
                            key={ratio}
                            onClick={() => updateAdj({ aspectRatio: ratio })}
                            className={`text-[10px] py-1 rounded border transition-colors ${
                              adj.aspectRatio === ratio
                                ? "bg-accent text-white border-accent"
                                : "bg-surface border-border text-foreground hover:bg-border/50"
                            }`}
                          >
                            {ratio === "original" ? "Orig" : ratio}
                          </button>
                        )
                      )}
                    </div>
                  </div>

                  {/* Rotate & Flip */}
                  <div className="flex items-center gap-1.5 pt-0.5">
                    <button
                      onClick={rotateNext}
                      className="flex-1 flex items-center justify-center gap-1 text-[10px] py-1 rounded bg-surface border border-border hover:bg-border/50 transition-colors"
                      title="Rotate 90 degrees clockwise"
                    >
                      <RotateCw size={11} />
                      <span>{adj.rotation}°</span>
                    </button>
                    <button
                      onClick={() => updateAdj({ flipH: !adj.flipH })}
                      className={`flex-1 flex items-center justify-center gap-1 text-[10px] py-1 rounded border transition-colors ${
                        adj.flipH
                          ? "bg-accent text-white border-accent"
                          : "bg-surface border-border hover:bg-border/50"
                      }`}
                      title="Flip horizontally"
                    >
                      <FlipHorizontal2 size={11} />
                      <span>Flip H</span>
                    </button>
                    <button
                      onClick={() => updateAdj({ flipV: !adj.flipV })}
                      className={`flex-1 flex items-center justify-center gap-1 text-[10px] py-1 rounded border transition-colors ${
                        adj.flipV
                          ? "bg-accent text-white border-accent"
                          : "bg-surface border-border hover:bg-border/50"
                      }`}
                      title="Flip vertically"
                    >
                      <FlipVertical2 size={11} />
                      <span>Flip V</span>
                    </button>
                  </div>
                </div>
              </section>
            )}

            {/* Export Presets */}
            <section className="pt-3 border-t border-border space-y-2.5">
              <div className="flex items-center gap-1.5 text-xs font-semibold">
                <Settings2 size={13} className="text-accent" />
                <span>Export Preset</span>
              </div>

              <div className="space-y-2 bg-surface-alt/50 p-2.5 rounded-lg border border-border">
                <div className="grid grid-cols-2 gap-2">
                  <label className="text-[10px] text-muted">
                    Format
                    <select
                      value={exportPreset.format}
                      onChange={(e) =>
                        onExportPresetChange({
                          ...exportPreset,
                          format: e.target.value as ExportFormat,
                        })
                      }
                      className="w-full mt-0.5 text-[11px] bg-surface border border-border rounded px-1.5 py-1 text-foreground"
                    >
                      <option value="mp4">MP4 (H.264)</option>
                      <option value="webm">WebM (VP8)</option>
                      <option value="gif">GIF (Animated)</option>
                      <option value="mp3">MP3 (Audio Only)</option>
                    </select>
                  </label>

                  <label className="text-[10px] text-muted">
                    Quality
                    <select
                      value={exportPreset.quality}
                      onChange={(e) =>
                        onExportPresetChange({
                          ...exportPreset,
                          quality: e.target.value as ExportQuality,
                        })
                      }
                      className="w-full mt-0.5 text-[11px] bg-surface border border-border rounded px-1.5 py-1 text-foreground"
                    >
                      <option value="high">High</option>
                      <option value="medium">Medium</option>
                      <option value="low">Low (Small)</option>
                    </select>
                  </label>
                </div>

                {exportPreset.format !== "mp3" && (
                  <label className="block text-[10px] text-muted">
                    Resolution
                    <select
                      value={exportPreset.resolution}
                      onChange={(e) =>
                        onExportPresetChange({
                          ...exportPreset,
                          resolution: e.target.value as ExportResolution,
                        })
                      }
                      className="w-full mt-0.5 text-[11px] bg-surface border border-border rounded px-1.5 py-1 text-foreground"
                    >
                      <option value="original">Original</option>
                      <option value="1080p">1080p (Full HD)</option>
                      <option value="720p">720p (HD)</option>
                      <option value="480p">480p (SD)</option>
                    </select>
                  </label>
                )}

                <p className="text-[10px] text-muted pt-0.5">
                  Engine:{" "}
                  {autoReencode
                    ? "Re-encode (Auto)"
                    : exportMode === "reencode"
                      ? "Re-encode (Accurate)"
                      : "Stream Copy (-c copy)"}
                </p>
              </div>
            </section>
          </div>
        ) : (
          <div className="space-y-5">
            {/* 1. Transitions */}
            <section className="space-y-2.5">
              <div className="flex items-center gap-1.5 text-xs font-semibold">
                <Sparkles size={13} className="text-accent" />
                <span>Transitions</span>
              </div>

              <div className="space-y-2 bg-surface-alt/50 p-2.5 rounded-lg border border-border">
                <div>
                  <div className="flex justify-between text-[11px] mb-1">
                    <span className="text-muted">Fade In</span>
                    <span className="font-mono">
                      {transitions.fadeInDuration.toFixed(1)}s
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={5}
                    step={0.5}
                    value={transitions.fadeInDuration}
                    onChange={(e) =>
                      onTransitionsChange({
                        ...transitions,
                        fadeInDuration: parseFloat(e.target.value),
                      })
                    }
                    className="w-full h-1 bg-border rounded-lg appearance-none cursor-pointer"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-[11px] mb-1">
                    <span className="text-muted">Fade Out</span>
                    <span className="font-mono">
                      {transitions.fadeOutDuration.toFixed(1)}s
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={5}
                    step={0.5}
                    value={transitions.fadeOutDuration}
                    onChange={(e) =>
                      onTransitionsChange({
                        ...transitions,
                        fadeOutDuration: parseFloat(e.target.value),
                      })
                    }
                    className="w-full h-1 bg-border rounded-lg appearance-none cursor-pointer"
                  />
                </div>

                <div className="flex items-center gap-3 pt-1">
                  <label className="flex items-center gap-1.5 text-[11px] text-muted cursor-pointer">
                    <input
                      type="checkbox"
                      checked={transitions.audioFadeIn}
                      onChange={(e) =>
                        onTransitionsChange({
                          ...transitions,
                          audioFadeIn: e.target.checked,
                        })
                      }
                      className="accent-accent"
                    />
                    Audio In
                  </label>
                  <label className="flex items-center gap-1.5 text-[11px] text-muted cursor-pointer">
                    <input
                      type="checkbox"
                      checked={transitions.audioFadeOut}
                      onChange={(e) =>
                        onTransitionsChange({
                          ...transitions,
                          audioFadeOut: e.target.checked,
                        })
                      }
                      className="accent-accent"
                    />
                    Audio Out
                  </label>
                </div>
              </div>
            </section>

            {/* 2. Audio Overlay */}
            <section className="space-y-2.5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5 text-xs font-semibold">
                  <Music size={13} className="text-amber-500" />
                  <span>Audio Overlay</span>
                </div>
                <input
                  ref={audioInputRef}
                  type="file"
                  accept="audio/mpeg,audio/mp3,audio/*"
                  className="hidden"
                  onChange={handleAudioFile}
                />
                {!audioOverlay && (
                  <button
                    onClick={() => audioInputRef.current?.click()}
                    className="flex items-center gap-1 text-[11px] px-2 py-0.5 rounded bg-surface-alt hover:bg-border transition-colors"
                  >
                    <Upload size={11} />
                    <span>Add MP3</span>
                  </button>
                )}
              </div>

              {audioOverlay ? (
                <div className="space-y-2 bg-surface-alt/50 p-2.5 rounded-lg border border-border">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium truncate">
                      {audioOverlay.name}
                    </span>
                    <button
                      onClick={() => onAudioOverlayChange(null)}
                      className="text-muted hover:text-danger p-0.5 transition-colors"
                      title="Remove background audio"
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>

                  <div>
                    <div className="flex justify-between text-[11px] mb-1">
                      <span className="text-muted">Music Volume</span>
                      <span className="font-mono">
                        {Math.round(audioOverlay.volume * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.05}
                      max={1}
                      step={0.05}
                      value={audioOverlay.volume}
                      onChange={(e) =>
                        onAudioOverlayChange({
                          ...audioOverlay,
                          volume: parseFloat(e.target.value),
                        })
                      }
                      className="w-full h-1 bg-border rounded-lg appearance-none cursor-pointer"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-1.5">
                    <label className="text-[10px] text-muted">
                      Start (s)
                      <input
                        type="number"
                        min={0}
                        max={Math.max(0, (audioOverlay.endTime ?? totalDuration) - 0.3)}
                        step={0.1}
                        value={Number(audioOverlay.startTime.toFixed(2))}
                        onChange={(e) => {
                          const raw = parseFloat(e.target.value);
                          const val = isFinite(raw) ? raw : 0;
                          const maxStart = Math.max(
                            0,
                            (audioOverlay.endTime ?? totalDuration) - 0.3
                          );
                          onAudioOverlayChange({
                            ...audioOverlay,
                            startTime: Math.max(0, Math.min(maxStart, val)),
                          });
                        }}
                        className="w-full mt-0.5 text-[11px] font-mono bg-surface border border-border rounded px-1.5 py-0.5"
                      />
                    </label>
                    <label className="text-[10px] text-muted">
                      End (s)
                      <input
                        type="number"
                        min={audioOverlay.startTime + 0.3}
                        max={totalDuration}
                        step={0.1}
                        value={Number(
                          (audioOverlay.endTime ?? totalDuration).toFixed(2)
                        )}
                        onChange={(e) => {
                          const raw = parseFloat(e.target.value);
                          if (!isFinite(raw)) return;
                          const clamped = Math.max(
                            audioOverlay.startTime + 0.3,
                            Math.min(totalDuration, raw)
                          );
                          onAudioOverlayChange({
                            ...audioOverlay,
                            endTime:
                              clamped >= totalDuration - 0.05 ? null : clamped,
                          });
                        }}
                        className="w-full mt-0.5 text-[11px] font-mono bg-surface border border-border rounded px-1.5 py-0.5"
                      />
                    </label>
                  </div>

                  <label className="flex items-center gap-1.5 text-[11px] text-muted cursor-pointer">
                    <input
                      type="checkbox"
                      checked={audioOverlay.ducking}
                      onChange={(e) =>
                        onAudioOverlayChange({
                          ...audioOverlay,
                          ducking: e.target.checked,
                        })
                      }
                      className="accent-accent"
                    />
                    Volume Ducking (under voice)
                  </label>

                  {audioOverlay.ducking && (
                    <div>
                      <div className="flex justify-between text-[11px] mb-1">
                        <span className="text-muted">Ducking Depth</span>
                        <span className="font-mono">
                          {Math.round(audioOverlay.duckAmount * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0.1}
                        max={0.9}
                        step={0.1}
                        value={audioOverlay.duckAmount}
                        onChange={(e) =>
                          onAudioOverlayChange({
                            ...audioOverlay,
                            duckAmount: parseFloat(e.target.value),
                          })
                        }
                        className="w-full h-1 bg-border rounded-lg appearance-none cursor-pointer"
                      />
                    </div>
                  )}

                  <p className="text-[10px] text-muted">
                    Drag, trim, or use arrow keys on the amber track to offset
                    start/end.
                  </p>
                </div>
              ) : (
                <p className="text-[11px] text-muted">
                  Add a background MP3 track with optional volume ducking.
                </p>
              )}
            </section>

            {/* 3. Text Captions */}
            <section className="space-y-2.5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5 text-xs font-semibold">
                  <Type size={13} className="text-emerald-500" />
                  <span>Text Captions</span>
                </div>
                <button
                  onClick={addCaption}
                  className="flex items-center gap-1 text-[11px] px-2 py-0.5 rounded bg-surface-alt hover:bg-border transition-colors"
                >
                  <Plus size={11} />
                  <span>Add</span>
                </button>
              </div>

              {textOverlays.length === 0 ? (
                <p className="text-[11px] text-muted">
                  No captions yet. Click Add to place one at the playhead.
                </p>
              ) : (
                <div className="space-y-2">
                  {textOverlays.map((cap) => (
                    <div
                      key={cap.id}
                      className="p-2.5 rounded-lg bg-surface-alt/50 border border-border space-y-2"
                    >
                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          value={cap.text}
                          onChange={(e) =>
                            updateCaption(cap.id, { text: e.target.value })
                          }
                          placeholder="Caption text..."
                          className="flex-1 text-xs bg-surface border border-border rounded px-2 py-1 focus:outline-none focus:border-accent"
                        />
                        <button
                          onClick={() => removeCaption(cap.id)}
                          className="text-muted hover:text-danger p-1 transition-colors"
                          title="Delete caption"
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>

                      <div className="grid grid-cols-2 gap-1.5">
                        <label className="text-[10px] text-muted">
                          Start (s)
                          <input
                            type="number"
                            min={0}
                            max={totalDuration}
                            step={0.1}
                            value={cap.startTime}
                            onChange={(e) =>
                              updateCaption(cap.id, {
                                startTime: Math.max(
                                  0,
                                  parseFloat(e.target.value) || 0
                                ),
                              })
                            }
                            className="w-full mt-0.5 text-[11px] font-mono bg-surface border border-border rounded px-1.5 py-0.5"
                          />
                        </label>
                        <label className="text-[10px] text-muted">
                          End (s)
                          <input
                            type="number"
                            min={0}
                            max={totalDuration}
                            step={0.1}
                            value={cap.endTime}
                            onChange={(e) =>
                              updateCaption(cap.id, {
                                endTime: Math.max(
                                  cap.startTime + 0.1,
                                  parseFloat(e.target.value) || 0.1
                                ),
                              })
                            }
                            className="w-full mt-0.5 text-[11px] font-mono bg-surface border border-border rounded px-1.5 py-0.5"
                          />
                        </label>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <select
                          value={cap.position}
                          onChange={(e) =>
                            updateCaption(cap.id, {
                              position: e.target.value as CaptionPosition,
                            })
                          }
                          className="flex-1 text-[11px] bg-surface border border-border rounded px-1.5 py-0.5"
                        >
                          <option value="top">Top</option>
                          <option value="center">Center</option>
                          <option value="bottom">Bottom</option>
                        </select>
                        <input
                          type="number"
                          min={16}
                          max={72}
                          value={cap.fontSize}
                          onChange={(e) =>
                            updateCaption(cap.id, {
                              fontSize: parseInt(e.target.value, 10) || 32,
                            })
                          }
                          title="Font size"
                          className="w-14 text-[11px] font-mono bg-surface border border-border rounded px-1.5 py-0.5"
                        />
                        <input
                          type="color"
                          value={cap.color}
                          onChange={(e) =>
                            updateCaption(cap.id, { color: e.target.value })
                          }
                          title="Text color"
                          className="w-6 h-6 rounded border border-border cursor-pointer bg-transparent"
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* 4. Watermark */}
            <section className="space-y-2.5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5 text-xs font-semibold">
                  <Stamp size={13} className="text-sky-500" />
                  <span>Watermark</span>
                </div>
                <label className="flex items-center gap-1.5 text-[11px] text-muted cursor-pointer">
                  <input
                    type="checkbox"
                    checked={watermark.enabled}
                    onChange={(e) =>
                      onWatermarkChange({
                        ...watermark,
                        enabled: e.target.checked,
                      })
                    }
                    className="accent-accent"
                  />
                  Enable
                </label>
              </div>

              {watermark.enabled && (
                <div className="p-2.5 rounded-lg bg-surface-alt/50 border border-border space-y-2">
                  <input
                    type="text"
                    value={watermark.text}
                    onChange={(e) =>
                      onWatermarkChange({ ...watermark, text: e.target.value })
                    }
                    disabled={!!watermark.imageFile}
                    placeholder="Watermark text..."
                    className="w-full text-xs bg-surface border border-border rounded px-2 py-1 focus:outline-none focus:border-accent disabled:opacity-50"
                  />

                  <div className="flex items-center gap-1.5">
                    <input
                      ref={wmImageInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="hidden"
                      onChange={handleWatermarkImage}
                    />
                    <button
                      onClick={() => wmImageInputRef.current?.click()}
                      className="flex-1 flex items-center justify-center gap-1 text-[11px] py-1 rounded bg-surface border border-border hover:bg-border/50 transition-colors"
                    >
                      <Upload size={11} />
                      <span>
                        {watermark.imageFile ? "Change Logo" : "Use Image Logo"}
                      </span>
                    </button>
                    {watermark.imageFile && (
                      <button
                        onClick={() =>
                          onWatermarkChange({
                            ...watermark,
                            imageFile: null,
                            imageUrl: null,
                          })
                        }
                        className="p-1 rounded text-muted hover:text-danger"
                        title="Remove logo image"
                      >
                        <Trash2 size={12} />
                      </button>
                    )}
                  </div>

                  <select
                    value={watermark.position}
                    onChange={(e) =>
                      onWatermarkChange({
                        ...watermark,
                        position: e.target.value as WatermarkPosition,
                      })
                    }
                    className="w-full text-[11px] bg-surface border border-border rounded px-2 py-1"
                  >
                    <option value="top-left">Top Left</option>
                    <option value="top-right">Top Right</option>
                    <option value="bottom-left">Bottom Left</option>
                    <option value="bottom-right">Bottom Right</option>
                  </select>

                  <div>
                    <div className="flex justify-between text-[11px] mb-1">
                      <span className="text-muted">Opacity</span>
                      <span className="font-mono">
                        {Math.round(watermark.opacity * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.1}
                      max={1}
                      step={0.05}
                      value={watermark.opacity}
                      onChange={(e) =>
                        onWatermarkChange({
                          ...watermark,
                          opacity: parseFloat(e.target.value),
                        })
                      }
                      className="w-full h-1 bg-border rounded-lg appearance-none cursor-pointer"
                    />
                  </div>
                </div>
              )}
            </section>
          </div>
        )}
      </div>
    </aside>
  );
}

function PropertyRow({
  icon,
  label,
  value,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
}) {
  return (
    <div className="flex items-start gap-2">
      <span className="text-muted mt-0.5">{icon}</span>
      <div className="min-w-0">
        <p className="text-[10px] uppercase tracking-wider text-muted">
          {label}
        </p>
        <p className="text-xs break-all">{value}</p>
      </div>
    </div>
  );
}
