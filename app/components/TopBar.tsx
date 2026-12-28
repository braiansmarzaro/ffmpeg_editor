"use client";

import { useRef } from "react";
import {
  Download,
  Sun,
  Moon,
  Loader2,
  FolderPlus,
  RefreshCw,
  AlertCircle,
  X,
  Undo2,
  Redo2,
  Square,
} from "lucide-react";
import { useTheme } from "../hooks/useTheme";
import type { ExportMode } from "../types/editor";

interface TopBarProps {
  projectName: string;
  onProjectNameChange: (name: string) => void;
  onExport: () => void;
  onCancelExport: () => void;
  onAddClips: (files: FileList) => void;
  onReplaceClip: (files: FileList) => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  exporting: boolean;
  loading: boolean;
  progress: number;
  stage: string;
  hasVideo: boolean;
  exportMode: ExportMode;
  onExportModeChange: (mode: ExportMode) => void;
  autoReencode: boolean;
  error: string | null;
  onClearError: () => void;
}

export default function TopBar({
  projectName,
  onProjectNameChange,
  onExport,
  onCancelExport,
  onAddClips,
  onReplaceClip,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  exporting,
  loading,
  progress,
  stage,
  hasVideo,
  exportMode,
  onExportModeChange,
  autoReencode,
  error,
  onClearError,
}: TopBarProps) {
  const { dark, toggle } = useTheme();
  const addInputRef = useRef<HTMLInputElement>(null);
  const replaceInputRef = useRef<HTMLInputElement>(null);

  const busy = exporting || loading;

  return (
    <header className="bg-surface border-b border-border shrink-0">
      <div className="flex items-center justify-between px-4 h-12 gap-3">
        {/* Left: Brand + editable project name */}
        <div className="flex items-center gap-3 min-w-0">
          <span className="text-lg font-semibold tracking-tight text-accent shrink-0">
            QuickCut
          </span>
          <span className="text-border select-none">/</span>
          <input
            type="text"
            value={projectName}
            onChange={(e) => onProjectNameChange(e.target.value)}
            aria-label="Project name"
            className="text-sm font-medium bg-transparent border border-transparent hover:border-border focus:border-accent focus:outline-none rounded px-2 py-0.5 w-44 truncate transition-colors"
            placeholder="Untitled Project"
          />
        </div>

        {/* Right: Undo/Redo, File controls, export mode, theme, Export */}
        <div className="flex items-center gap-2 shrink-0">
          <input
            ref={addInputRef}
            type="file"
            accept="video/mp4,video/*"
            multiple
            className="hidden"
            onChange={(e) => {
              if (e.target.files && e.target.files.length > 0) {
                onAddClips(e.target.files);
                e.target.value = "";
              }
            }}
          />
          <input
            ref={replaceInputRef}
            type="file"
            accept="video/mp4,video/*"
            className="hidden"
            onChange={(e) => {
              if (e.target.files && e.target.files.length > 0) {
                onReplaceClip(e.target.files);
                e.target.value = "";
              }
            }}
          />

          {(hasVideo || canUndo || canRedo) && (
            <div className="flex items-center gap-0.5 mr-1 border-r border-border pr-2">
              <button
                onClick={onUndo}
                disabled={!canUndo || busy}
                className="p-1.5 rounded-lg hover:bg-surface-alt disabled:opacity-35 transition-colors"
                title="Undo (Ctrl+Z)"
                aria-label="Undo"
              >
                <Undo2 size={15} />
              </button>
              <button
                onClick={onRedo}
                disabled={!canRedo || busy}
                className="p-1.5 rounded-lg hover:bg-surface-alt disabled:opacity-35 transition-colors"
                title="Redo (Ctrl+Y or Ctrl+Shift+Z)"
                aria-label="Redo"
              >
                <Redo2 size={15} />
              </button>
            </div>
          )}

          {hasVideo && (
            <>

              <button
                onClick={() => addInputRef.current?.click()}
                disabled={busy}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-surface-alt text-foreground hover:bg-border disabled:opacity-40 transition-colors"
                title="Add another video clip to the timeline"
              >
                <FolderPlus size={14} />
                <span className="hidden sm:inline">Add Clip</span>
              </button>

              <button
                onClick={() => replaceInputRef.current?.click()}
                disabled={busy}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-surface-alt text-foreground hover:bg-border disabled:opacity-40 transition-colors"
                title="Open a new video (replaces current project)"
              >
                <RefreshCw size={14} />
                <span className="hidden sm:inline">New Video</span>
              </button>

              <select
                value={autoReencode ? "reencode" : exportMode}
                disabled={busy || autoReencode}
                onChange={(e) =>
                  onExportModeChange(e.target.value as ExportMode)
                }
                title={
                  autoReencode
                    ? "Re-encode is automatically enabled because effects, clip adjustments, or format presets are active"
                    : "Choose Fast Stream Copy or Frame-Accurate Re-encode"
                }
                className="text-xs bg-surface-alt border border-border rounded-lg px-2 py-1.5 text-foreground focus:outline-none focus:border-accent disabled:opacity-70"
              >
                <option value="copy">Fast Copy</option>
                <option value="reencode">
                  {autoReencode ? "Re-encode (Auto)" : "Re-encode (Accurate)"}
                </option>
              </select>
            </>
          )}

          <button
            onClick={toggle}
            className="p-2 rounded-lg hover:bg-surface-alt transition-colors"
            aria-label="Toggle theme"
          >
            {dark ? <Sun size={18} /> : <Moon size={18} />}
          </button>

          <button
            onClick={onExport}
            disabled={!hasVideo || busy}
            className="flex items-center gap-2 px-4 py-1.5 rounded-lg bg-accent text-white text-sm font-medium hover:bg-accent-hover disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
          >
            {busy ? (
              <>
                <Loader2 size={16} className="animate-spin" />
                <span>{loading ? "Loading..." : `${progress}%`}</span>
              </>
            ) : (
              <>
                <Download size={16} />
                <span>Export</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Encoding progress bar strip with Cancel button */}
      {busy && (
        <div className="px-4 py-1.5 bg-surface-alt/70 border-t border-border flex items-center gap-3">
          <div className="flex-1 h-2 bg-border rounded-full overflow-hidden">
            <div
              className={`h-full bg-accent transition-all duration-200 ${
                loading ? "w-1/3 animate-pulse" : ""
              }`}
              style={
                loading ? undefined : { width: `${Math.max(2, progress)}%` }
              }
            />
          </div>
          <span className="text-[11px] font-mono text-muted shrink-0">
            {stage || (loading ? "Initializing FFmpeg..." : "Processing...")}{" "}
            {!loading && `(${progress}%)`}
          </span>
          <button
            onClick={onCancelExport}
            className="flex items-center gap-1 px-2 py-0.5 rounded bg-danger/15 hover:bg-danger/25 text-danger text-[11px] font-medium transition-colors shrink-0"
            title="Cancel export"
          >
            <Square size={10} />
            <span>Cancel</span>
          </button>
        </div>
      )}

      {/* Error / status banner */}
      {error && (
        <div className="px-4 py-2 bg-danger/15 border-t border-danger/30 text-danger text-xs flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <AlertCircle size={14} className="shrink-0" />
            <span className="truncate">{error}</span>
          </div>
          <button
            onClick={onClearError}
            className="p-0.5 rounded hover:bg-danger/20 transition-colors shrink-0"
            aria-label="Dismiss error"
          >
            <X size={14} />
          </button>
        </div>
      )}
    </header>
  );
}
