import type { CaptionPosition, WatermarkPosition } from "../types/editor";

export function formatTimeMs(seconds: number): string {
  const safe = Math.max(0, isFinite(seconds) ? seconds : 0);
  const m = Math.floor(safe / 60);
  const s = Math.floor(safe % 60);
  const ms = Math.floor((safe % 1) * 1000);
  return `${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}.${ms.toString().padStart(3, "0")}`;
}

export function parseTimeMs(input: string): number | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  // Support pure seconds like "12.345" or "12"
  if (/^\d+(\.\d+)?$/.test(trimmed)) {
    const val = parseFloat(trimmed);
    return isFinite(val) ? val : null;
  }

  // Support MM:SS or MM:SS.mmm or HH:MM:SS.mmm
  const parts = trimmed.split(":");
  if (parts.length === 2) {
    const mins = parseInt(parts[0], 10);
    const secs = parseFloat(parts[1]);
    if (isNaN(mins) || isNaN(secs) || mins < 0 || secs < 0 || secs >= 60) {
      return null;
    }
    return mins * 60 + secs;
  }
  if (parts.length === 3) {
    const hrs = parseInt(parts[0], 10);
    const mins = parseInt(parts[1], 10);
    const secs = parseFloat(parts[2]);
    if (
      isNaN(hrs) ||
      isNaN(mins) ||
      isNaN(secs) ||
      hrs < 0 ||
      mins < 0 ||
      mins >= 60 ||
      secs < 0 ||
      secs >= 60
    ) {
      return null;
    }
    return hrs * 3600 + mins * 60 + secs;
  }

  return null;
}

export function getVideoMetadata(
  url: string
): Promise<{ duration: number; width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const video = document.createElement("video");
    video.preload = "metadata";
    video.muted = true;
    video.playsInline = true;

    const cleanup = () => {
      video.removeAttribute("src");
      video.load();
    };

    video.onloadedmetadata = () => {
      const result = {
        duration: isFinite(video.duration) ? video.duration : 0,
        width: video.videoWidth || 0,
        height: video.videoHeight || 0,
      };
      cleanup();
      resolve(result);
    };

    video.onerror = () => {
      cleanup();
      reject(new Error("Could not read video metadata"));
    };

    video.src = url;
  });
}

export async function extractThumbnails(
  url: string,
  duration: number,
  count = 10
): Promise<string[]> {
  if (duration <= 0 || count <= 0) return [];

  return new Promise((resolve) => {
    const video = document.createElement("video");
    video.preload = "auto";
    video.muted = true;
    video.playsInline = true;
    video.crossOrigin = "anonymous";

    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    const thumbs: string[] = [];

    const cleanup = () => {
      video.removeAttribute("src");
      video.load();
    };

    if (!ctx) {
      resolve([]);
      return;
    }

    let currentIdx = 0;

    const captureNext = () => {
      if (currentIdx >= count) {
        cleanup();
        resolve(thumbs);
        return;
      }
      const targetTime = Math.min(
        Math.max(0.05, ((currentIdx + 0.5) / count) * duration),
        Math.max(0.05, duration - 0.05)
      );
      video.currentTime = targetTime;
    };

    video.onloadeddata = () => {
      const aspect =
        video.videoWidth && video.videoHeight
          ? video.videoWidth / video.videoHeight
          : 16 / 9;
      canvas.height = 56;
      canvas.width = Math.max(40, Math.round(56 * aspect));
      captureNext();
    };

    video.onseeked = () => {
      try {
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        thumbs.push(canvas.toDataURL("image/jpeg", 0.6));
      } catch {
        // Ignore frame capture errors
      }
      currentIdx++;
      captureNext();
    };

    video.onerror = () => {
      cleanup();
      resolve(thumbs);
    };

    // Timeout safeguard so broken codecs don't hang thumbnail generation
    const timeout = window.setTimeout(() => {
      cleanup();
      resolve(thumbs);
    }, 15000);

    const origResolve = resolve;
    video.onabort = () => {
      window.clearTimeout(timeout);
      origResolve(thumbs);
    };

    video.src = url;
  });
}

const MAX_WAVEFORM_BYTES = 150 * 1024 * 1024; // Avoid decoding huge files into RAM

export async function extractWaveform(
  file: File,
  buckets = 80
): Promise<number[]> {
  if (file.size > MAX_WAVEFORM_BYTES) return [];

  let audioCtx: AudioContext | null = null;
  try {
    const arrayBuffer = await file.arrayBuffer();
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return [];

    audioCtx = new AudioCtx();
    const audioBuffer = await audioCtx.decodeAudioData(arrayBuffer);
    const channelData = audioBuffer.getChannelData(0);
    const blockSize = Math.max(1, Math.floor(channelData.length / buckets));
    const peaks: number[] = [];

    for (let i = 0; i < buckets; i++) {
      const start = i * blockSize;
      const end = Math.min(start + blockSize, channelData.length);
      let max = 0;
      const step = Math.max(1, Math.floor((end - start) / 100));
      for (let j = start; j < end; j += step) {
        const abs = Math.abs(channelData[j]);
        if (abs > max) max = abs;
      }
      peaks.push(max);
    }

    const peakMax = Math.max(...peaks, 0.01);
    return peaks.map((p) => Math.min(1, p / peakMax));
  } catch {
    return [];
  } finally {
    if (audioCtx) {
      audioCtx.close().catch(() => {});
    }
  }
}

/**
 * Renders a text caption onto a transparent PNG matching the output video dimensions,
 * so FFmpeg can composite it with the built-in `overlay` filter without needing external fonts.
 */
export async function renderCaptionToPng(
  text: string,
  width: number,
  height: number,
  position: CaptionPosition,
  fontSize: number,
  color: string
): Promise<Uint8Array> {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(2, Math.round(width || 1280));
  canvas.height = Math.max(2, Math.round(height || 720));
  const ctx = canvas.getContext("2d");
  if (!ctx) return new Uint8Array();

  const scaledFont = Math.max(
    8,
    Math.min(
      Math.round(canvas.height * 0.2),
      Math.round((fontSize / 720) * canvas.height)
    )
  );
  ctx.font = `700 ${scaledFont}px sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  const lines = text.split("\n").slice(0, 4);
  const lineHeight = scaledFont * 1.3;
  const blockHeight = lines.length * lineHeight;

  let centerY = canvas.height * 0.85;
  if (position === "top") centerY = canvas.height * 0.14;
  else if (position === "center") centerY = canvas.height * 0.5;

  const startY = centerY - blockHeight / 2 + lineHeight / 2;

  // Semi-transparent pill background for legibility
  const maxWidth = Math.max(
    ...lines.map((l) => ctx.measureText(l).width),
    Math.min(40, canvas.width * 0.4)
  );
  const padX = Math.round(scaledFont * 0.6);
  const padY = Math.round(scaledFont * 0.35);
  ctx.fillStyle = "rgba(0, 0, 0, 0.55)";
  ctx.beginPath();
  ctx.roundRect(
    canvas.width / 2 - maxWidth / 2 - padX,
    centerY - blockHeight / 2 - padY,
    maxWidth + padX * 2,
    blockHeight + padY * 2,
    Math.round(scaledFont * 0.25)
  );
  ctx.fill();

  ctx.fillStyle = color || "#ffffff";
  ctx.shadowColor = "rgba(0, 0, 0, 0.85)";
  ctx.shadowBlur = 4;
  lines.forEach((line, idx) => {
    ctx.fillText(line, canvas.width / 2, startY + idx * lineHeight);
  });

  const blob = await new Promise<Blob | null>((res) =>
    canvas.toBlob(res, "image/png")
  );
  if (!blob) return new Uint8Array();
  return new Uint8Array(await blob.arrayBuffer());
}

/**
 * Renders a text watermark onto a transparent PNG matching the output video dimensions.
 */
export async function renderTextWatermarkToPng(
  text: string,
  width: number,
  height: number,
  position: WatermarkPosition,
  opacity: number
): Promise<Uint8Array> {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(2, Math.round(width || 1280));
  canvas.height = Math.max(2, Math.round(height || 720));
  const ctx = canvas.getContext("2d");
  if (!ctx) return new Uint8Array();

  const fontSize = Math.max(8, Math.round(canvas.height * 0.036));
  const margin = Math.max(4, Math.round(canvas.height * 0.04));

  ctx.save();
  ctx.globalAlpha = Math.min(1, Math.max(0.1, opacity));
  ctx.font = `600 ${fontSize}px sans-serif`;
  ctx.fillStyle = "#ffffff";
  ctx.shadowColor = "rgba(0, 0, 0, 0.75)";
  ctx.shadowBlur = 6;

  const isRight = position.endsWith("right");
  const isBottom = position.startsWith("bottom");
  ctx.textAlign = isRight ? "right" : "left";
  ctx.textBaseline = isBottom ? "bottom" : "top";

  const x = isRight ? canvas.width - margin : margin;
  const y = isBottom ? canvas.height - margin : margin;
  ctx.fillText(text, x, y);
  ctx.restore();

  const blob = await new Promise<Blob | null>((res) =>
    canvas.toBlob(res, "image/png")
  );
  if (!blob) return new Uint8Array();
  return new Uint8Array(await blob.arrayBuffer());
}
