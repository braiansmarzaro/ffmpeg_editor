# QuickCut — Browser-Based Video Editor

A fast, privacy-focused video editor that runs 100% client-side in the browser using **Next.js**, **Tailwind CSS**, and **FFmpeg.wasm**. Your video files never leave your machine.

## Features

### Core Trimmer & Timeline
- **Drag-and-Drop / Multi-File Input:** Load `.mp4` (H.264/AAC) clips with automatic >500 MB browser-memory warnings and one-click **Add Clip** / **New Video** controls.
- **Interactive Video Preview:** Custom transport controls, keyboard shortcuts (`Space` to play/pause, `←`/`→` to seek, `Ctrl+Z` / `Ctrl+Y` / `Ctrl+Shift+Z` for Undo/Redo), automatic skipping of removed segments, and live WYSIWYG overlay previews.
- **Zoomable Timeline with Visuals:** 1x–8x zoomable timeline with extracted filmstrip thumbnails, Web Audio waveform peaks, draggable cut markers, Blade mode toggle, Trim Before/After, and precision millisecond (`MM:SS.mmm`) cut/range inputs.
- **Per-Clip Adjustments:** Playback speed (`0.5x`–`2.0x`), clip volume/mute, aspect-ratio crop (`Original`, `16:9`, `9:16`, `1:1`), 90° rotation, and horizontal/vertical flip.
- **Dual Export Engine & Presets:** Instant stream copy (`-c copy`) with H.264/AAC re-encoding fallback, export cancellation, and format (`MP4`, `WebM`, `GIF`, `MP3 Audio`), resolution (`Original`, `1080p`, `720p`, `480p`), and quality (`High`, `Medium`, `Low`) presets.
- **Multi-Clip & Effects:** Reorder/merge multiple clips via `ffmpeg -f concat`, video/audio fade-in & fade-out, looping MP3 background audio with sidechain volume ducking & draggable timing, timed text captions, and text/image watermarks.
- **Self-Hosted FFmpeg & Auto-Save Drafts:** `@ffmpeg/core` and `@ffmpeg/core-mt` WASM assets are synced locally to `public/ffmpeg/` for offline/same-origin reliability, and work-in-progress projects auto-save to IndexedDB with a Restore Draft banner on reload.

## Tech Stack
- **Framework:** Next.js 16 (App Router) + React 19 + TypeScript
- **Styling:** Tailwind CSS v4 + Lucide Icons
- **Media Engine:** `@ffmpeg/ffmpeg`, `@ffmpeg/util`, `@ffmpeg/core`, `@ffmpeg/core-mt` (WebAssembly) with COOP/COEP headers in `next.config.ts` and `vercel.json`
- **Testing:** Vitest (unit tests) + Playwright (E2E tests)

## Getting Started

```bash
npm install
npm run dev
```

`predev` and `prebuild` automatically run `npm run sync:ffmpeg` to copy the self-hosted FFmpeg WASM assets into `public/ffmpeg/`.

Open [http://localhost:3000](http://localhost:3000) in your browser.

## Scripts

- `npm run dev` — Sync FFmpeg assets and start development server
- `npm run build` — Sync FFmpeg assets and create production build
- `npm run start` — Serve production build
- `npm run sync:ffmpeg` — Copy `@ffmpeg/core` and `@ffmpeg/core-mt` assets into `public/ffmpeg/`
- `npm run lint` — Run ESLint
- `npm test` — Run Vitest unit tests
- `npm run test:e2e` — Run Playwright E2E tests against the production server

## Deployment (Vercel)

[`vercel.json`](vercel.json) and [`next.config.ts`](next.config.ts) configure:
- `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp` on all routes (enabling `SharedArrayBuffer` multi-threading).
- `Cross-Origin-Resource-Policy: same-origin` and revalidated caching (`max-age=0, must-revalidate`) on `/ffmpeg/*`.
