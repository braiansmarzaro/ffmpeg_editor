"use client";

import { FileVideo, Clock, Maximize2, Film, Scissors } from "lucide-react";

interface ClipPropertiesProps {
  file: File | null;
  duration: number;
  videoWidth: number;
  videoHeight: number;
  cutCount: number;
  keptSegmentCount: number;
  outputDuration: number;
}

export default function ClipProperties({ file, duration, videoWidth, videoHeight, cutCount, keptSegmentCount, outputDuration }: ClipPropertiesProps) {
  const formatTime = (seconds: number) => {
    const m = Math.floor(seconds / 60);
    const s = Math.floor(seconds % 60);
    return `${m}m ${s}s`;
  };

  const formatFileSize = (bytes: number) => {
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  if (!file) {
    return (
      <aside className="w-64 bg-surface border-l border-border p-4 flex flex-col shrink-0">
        <h2 className="text-sm font-semibold mb-4">Clip Properties</h2>
        <p className="text-xs text-muted">No clip loaded</p>
      </aside>
    );
  }

  return (
    <aside className="w-64 bg-surface border-l border-border p-4 flex flex-col shrink-0 overflow-y-auto">
      <h2 className="text-sm font-semibold mb-4">Clip Properties</h2>

      <div className="space-y-3">
        <PropertyRow icon={<FileVideo size={14} />} label="File" value={file.name} />
        <PropertyRow icon={<Film size={14} />} label="Size" value={formatFileSize(file.size)} />
        <PropertyRow icon={<Clock size={14} />} label="Duration" value={formatTime(duration)} />
        <PropertyRow
          icon={<Maximize2 size={14} />}
          label="Resolution"
          value={videoWidth > 0 ? `${videoWidth} × ${videoHeight}` : "—"}
        />
        <PropertyRow icon={<Film size={14} />} label="Type" value={file.type || "video/mp4"} />
        {cutCount > 0 && (
          <>
            <PropertyRow icon={<Scissors size={14} />} label="Cuts" value={`${cutCount}`} />
            <PropertyRow icon={<Film size={14} />} label="Kept segments" value={`${keptSegmentCount}`} />
            <PropertyRow icon={<Clock size={14} />} label="Output duration" value={formatTime(outputDuration)} />
          </>
        )}
      </div>
    </aside>
  );
}

function PropertyRow({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <div className="flex items-start gap-2">
      <span className="text-muted mt-0.5">{icon}</span>
      <div className="min-w-0">
        <p className="text-[10px] uppercase tracking-wider text-muted">{label}</p>
        <p className="text-xs break-all">{value}</p>
      </div>
    </div>
  );
}
