# QuickCut — Browser-Based Video Editor

A fast, privacy-focused video editor that runs 100% client-side in the browser using **Next.js**, **Tailwind CSS**, and **FFmpeg.wasm**. Your video files never leave your machine.

## Features

### Phase 1 (Core Trimmer & Timeline)
- **Drag-and-Drop / Multi-File Input:** Load `.mp4` (H.264/AAC) clips with automatic >500 MB browser-memory warnings and one-click "Add Clip" / "New Video" controls.
- **Interactive Video Preview:** Custom transport controls, keyboard shortcuts (`Space` to play/pause, `←`/`→` to seek), automatic skipping of removed segments during playback, and live WYSIWYG overlay previews.
- **Zoomable Timeline with Visuals:** 1x–8x zoomable timeline with extracted filmstrip thumbnails, Web Audio waveform peaks, draggable cut markers, Blade mode toggle, Trim Before/After, and precision millisecond (`MM:SS.mmm`) cut/range inputs.
- **Dual Export Engine:** Instant stream copy (`-c copy`) by default with automatic or manual H.264/AAC re-encoding fallback, multi-threaded `SharedArrayBuffer` core (with single-threaded fallback), smooth overall progress bar, and error reporting.
- **Dark & Light Mode:** Desktop-first dark/light workspace.

### Phase 2 (Multi-Clip & Effects)
- **Multi-Clip Timeline:** Add, reorder, cut, and merge multiple video clips seamlessly via `ffmpeg -f concat` (with automatic resolution normalization when clips differ).
- **Transitions:** Video and audio fade-in / fade-out (`fade` / `afade`) with live preview.
- **Audio Overlays:** Add a looping background MP3 track with volume control and volume ducking.
- **Visual Overlays:** Timed text captions (top/center/bottom, custom size & color) and text or image logo watermarks with corner placement and opacity.

## Tech Stack
- **Framework:** Next.js 16 (App Router) + React 19 + TypeScript
- **Styling:** Tailwind CSS v4 + Lucide Icons
- **Media Engine:** `@ffmpeg/ffmpeg` & `@ffmpeg/util` (WebAssembly) with COOP/COEP headers in `next.config.ts`

## Getting Started

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

## Scripts

- `npm run dev` — Start development server
- `npm run build` — Create production build
- `npm run start` — Serve production build
- `npm run lint` — Run ESLint
