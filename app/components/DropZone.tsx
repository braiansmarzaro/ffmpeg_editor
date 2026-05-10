"use client";

import { useCallback, useState } from "react";
import { Upload } from "lucide-react";

interface DropZoneProps {
  onFileSelect: (file: File) => void;
}

export default function DropZone({ onFileSelect }: DropZoneProps) {
  const [dragOver, setDragOver] = useState(false);

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      setDragOver(false);
      const file = e.dataTransfer.files[0];
      if (file && file.type.startsWith("video/")) {
        onFileSelect(file);
      }
    },
    [onFileSelect]
  );

  const handleFileInput = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (file) onFileSelect(file);
    },
    [onFileSelect]
  );

  return (
    <div
      className={`flex-1 flex flex-col items-center justify-center rounded-lg border-2 border-dashed transition-colors cursor-pointer ${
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
      onClick={() => document.getElementById("file-input")?.click()}
    >
      <Upload size={48} className="text-muted mb-4" />
      <p className="text-foreground font-medium mb-1">
        Drop your video here
      </p>
      <p className="text-muted text-sm">or click to browse</p>
      <p className="text-muted/60 text-xs mt-2">Supports MP4 (H.264/AAC)</p>
      <input
        id="file-input"
        type="file"
        accept="video/mp4,video/*"
        className="hidden"
        onChange={handleFileInput}
      />
    </div>
  );
}
