"use client";

import { useCallback, useRef, useState } from "react";
import { Upload, AlertTriangle } from "lucide-react";
import { LARGE_FILE_THRESHOLD_BYTES } from "../types/editor";

interface DropZoneProps {
  onFilesSelect: (files: File[]) => void;
}

export default function DropZone({ onFilesSelect }: DropZoneProps) {
  const [dragOver, setDragOver] = useState(false);
  const [warning, setWarning] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const processFiles = useCallback(
    (fileList: FileList | null) => {
      if (!fileList || fileList.length === 0) return;
      const valid = Array.from(fileList).filter((f) =>
        f.type.startsWith("video/")
      );
      if (valid.length === 0) {
        setWarning("Please select valid video files (MP4 H.264/AAC recommended).");
        return;
      }

      const oversized = valid.filter((f) => f.size > LARGE_FILE_THRESHOLD_BYTES);
      if (oversized.length > 0) {
        setWarning(
          `${oversized[0].name} exceeds 500 MB. Browser memory limits may slow down or fail during export.`
        );
      } else {
        setWarning(null);
      }

      onFilesSelect(valid);
    },
    [onFilesSelect]
  );

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      setDragOver(false);
      processFiles(e.dataTransfer.files);
    },
    [processFiles]
  );

  const handleFileInput = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      processFiles(e.target.files);
      e.target.value = "";
    },
    [processFiles]
  );

  return (
    <div
      className={`flex-1 flex flex-col items-center justify-center rounded-lg border-2 border-dashed transition-colors cursor-pointer p-6 ${
        dragOver
          ? "border-accent bg-accent/10"
          : "border-border hover:border-muted"
      }`}
      onDragOver={(e) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={handleDrop}
      onClick={() => inputRef.current?.click()}
    >
      <Upload size={48} className="text-muted mb-4" />
      <p className="text-foreground font-medium mb-1">
        Drop your video(s) here
      </p>
      <p className="text-muted text-sm">or click to browse (supports multiple clips)</p>
      <p className="text-muted/60 text-xs mt-2">
        Supports MP4 (H.264/AAC) &middot; 100% client-side processing
      </p>

      {warning && (
        <div className="mt-4 flex items-center gap-2 px-3 py-2 rounded-lg bg-amber-500/15 border border-amber-500/30 text-amber-500 text-xs max-w-md text-center">
          <AlertTriangle size={14} className="shrink-0" />
          <span>{warning}</span>
        </div>
      )}

      <input
        ref={inputRef}
        id="file-input"
        type="file"
        accept="video/mp4,video/*"
        multiple
        className="hidden"
        onChange={handleFileInput}
      />
    </div>
  );
}
