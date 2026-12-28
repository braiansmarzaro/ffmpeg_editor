# Technical Specification: Browser-Based Video Editor (Client-Side)

## 1. Project Vision
To provide a fast, privacy-focused, and high-performance video editing experience directly in the browser. By leveraging **WebAssembly (Wasm)** and **FFmpeg**, the application eliminates the need for server-side processing, ensuring user data never leaves their machine.

## 2. Architecture Overview
The application will be built as a Single Page Application (SPA) using **Next.js**. The core engine relies on `ffmpeg.wasm`.

### Core Components:
- **UI Layer (Next.js + Tailwind CSS):** A "Pro" desktop-oriented interface.
- **Processing Layer (FFmpeg.wasm):** A WebAssembly port of FFmpeg running in a Web Worker.
- **Storage Layer (Browser RAM/Blob):** Temporary storage for input and output video fragments.

## 3. Phase 1: MVP (Single-Clip Trimmer)
The MVP focuses on the "Fast and Easy" value proposition.

### Functional Requirements:
- **File Input:** Drag-and-drop or file picker for `.mp4` (H.264/AAC).
- **Video Preview:** HTML5 `<video>` element with custom transport controls (Play/Pause, Seek).
- **Trimming Logic:** - Dual-handle slider to select `Start Time` and `End Time`.
  - Precision input fields for millisecond-accurate cutting.
- **Export Engine:**
  - Command: `ffmpeg -i input.mp4 -ss [start] -to [end] -c copy output.mp4` (Stream copying for instant results).
  - Fallback: Re-encoding mode if users apply filters (Fade-in/out).
- **Download:** Generate a Blob URL and trigger a browser download.

### UI Layout (Desktop-First):
- **Top Bar:** Project name and Export button.
- **Center Left:** Large Video Preview window.
- **Bottom:** Full-width Timeline with a zoomable seek bar and the clip's waveform/thumbnails.
- **Right Sidebar:** Clip properties (Duration, Resolution, Metadata).

## 4. Phase 2: Multi-Clip & Effects (Roadmap)
After the MVP, the following features will be integrated:

- **Multi-Clip Handling:**
  - A track-based timeline where clips can be snapped together.
  - Command: `ffmpeg -f concat` for seamless merging.
- **Transitions:**
  - Fade-in/Fade-out audio and video.
  - Command: `-vf "fade=t=in:st=0:d=1"`
- **Audio Overlays:**
  - Adding an MP3 background track with volume ducking.
- **Visual Overlays:**
  - Text captions and simple watermarks.

## 5. Technical Challenges & Mitigations
| Challenge | Mitigation |
| :--- | :--- |
| **Browser Memory Limits** | Implement "Chunked" processing for very large files; warn users if file size exceeds 500MB. |
| **Performance** | Use **SharedArrayBuffer** and Multi-threading (requires COOP/COEP headers). |
| **Codec Support** | Limit MVP to H.264 MP4 as it has the widest browser compatibility. |
| **UI Responsiveness** | Offload all FFmpeg operations to a **Web Worker** to keep the UI at 60fps. |

## 6. Implementation Tasklist
1. [x] Initialize Next.js project with Tailwind CSS.
2. [x] Integrate `@ffmpeg/ffmpeg` and `@ffmpeg/util`.
3. [x] Set up SharedArrayBuffer headers in `next.config.ts`.
4. [x] Build the Video Preview and Custom Seekbar.
5. [x] Implement the FFmpeg "Trim" command logic (Stream Copy + Re-encode fallback).
6. [x] Create the "Pro" Dark Mode UI layout.
7. [x] Add a progress bar for the encoding process.
8. [x] Phase 2: Multi-Clip timeline & `concat` merging, Fade transitions, Audio Overlays with ducking, and Text/Watermark overlays.