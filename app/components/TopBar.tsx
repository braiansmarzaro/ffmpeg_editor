"use client";

import { Download, Sun, Moon, Loader2 } from "lucide-react";
import { useTheme } from "../hooks/useTheme";

interface TopBarProps {
  onExport: () => void;
  exporting: boolean;
  progress: number;
  hasVideo: boolean;
}

export default function TopBar({ onExport, exporting, progress, hasVideo }: TopBarProps) {
  const { dark, toggle } = useTheme();

  return (
    <header className="flex items-center justify-between px-4 h-12 bg-surface border-b border-border shrink-0">
      <div className="flex items-center gap-2">
        <span className="text-lg font-semibold tracking-tight text-accent">QuickCut</span>
      </div>

      <div className="flex items-center gap-2">
        <button
          onClick={toggle}
          className="p-2 rounded-lg hover:bg-surface-alt transition-colors"
          aria-label="Toggle theme"
        >
          {dark ? <Sun size={18} /> : <Moon size={18} />}
        </button>

        <button
          onClick={onExport}
          disabled={!hasVideo || exporting}
          className="flex items-center gap-2 px-4 py-1.5 rounded-lg bg-accent text-white text-sm font-medium hover:bg-accent-hover disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
        >
          {exporting ? (
            <>
              <Loader2 size={16} className="animate-spin" />
              <span>{progress}%</span>
            </>
          ) : (
            <>
              <Download size={16} />
              <span>Export</span>
            </>
          )}
        </button>
      </div>
    </header>
  );
}
