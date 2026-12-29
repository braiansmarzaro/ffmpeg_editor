"use client";

import { useState, useRef, useCallback } from "react";
import { FFmpeg } from "@ffmpeg/ffmpeg";
import { fetchFile, toBlobURL } from "@ffmpeg/util";
import {
  getCrfForQuality,
  getExportFileMeta,
  getTargetDimensions,
  hasActiveEffects,
  hasClipAdjustments,
  hasNonDefaultPreset,
  mapIntervalToKeptIntervals,
  type ClipAdjustments,
  type ClipExportSegment,
  type ExportOptions,
  type TimeInterval,
  type WatermarkPosition,
} from "../types/editor";
import {
  renderCaptionToPng,
  renderTextWatermarkToPng,
} from "../utils/mediaAnalysis";

const LOCAL_CORE_MT_URL = "/ffmpeg/core-mt";
const LOCAL_CORE_ST_URL = "/ffmpeg/core";
const CDN_CORE_MT_URL = "https://unpkg.com/@ffmpeg/core-mt@0.12.6/dist/esm";
const CDN_CORE_ST_URL = "https://unpkg.com/@ffmpeg/core@0.12.6/dist/esm";

function getWatermarkOverlayCoords(position: WatermarkPosition): string {
  const pad = 20;
  switch (position) {
    case "top-left":
      return `${pad}:${pad}`;
    case "top-right":
      return `main_w-overlay_w-${pad}:${pad}`;
    case "bottom-left":
      return `${pad}:main_h-overlay_h-${pad}`;
    case "bottom-right":
    default:
      return `main_w-overlay_w-${pad}:main_h-overlay_h-${pad}`;
  }
}

function buildClipVideoFilters(
  adj: ClipAdjustments,
  targetW: number,
  targetH: number,
  forceNormalize: boolean
): string[] {
  const vf: string[] = [];

  if (adj.rotation === 90) vf.push("transpose=1");
  else if (adj.rotation === 180) vf.push("transpose=1", "transpose=1");
  else if (adj.rotation === 270) vf.push("transpose=2");

  if (adj.flipH) vf.push("hflip");
  if (adj.flipV) vf.push("vflip");

  if (adj.aspectRatio === "16:9") {
    vf.push("crop='min(iw,ih*16/9)':'min(ih,iw*9/16)'");
  } else if (adj.aspectRatio === "9:16") {
    vf.push("crop='min(iw,ih*9/16)':'min(ih,iw*16/9)'");
  } else if (adj.aspectRatio === "1:1") {
    vf.push("crop='min(iw,ih)':'min(iw,ih)'");
  }

  if (forceNormalize || adj.aspectRatio !== "original" || adj.rotation !== 0) {
    vf.push(
      `scale=${targetW}:${targetH}:force_original_aspect_ratio=decrease`,
      `pad=${targetW}:${targetH}:(ow-iw)/2:(oh-ih)/2`,
      "setsar=1"
    );
  } else {
    // Ensure even dimensions for libx264 + yuv420p on odd-sized sources without altering FPS
    vf.push("scale=trunc(iw/2)*2:trunc(ih/2)*2");
  }

  if (Math.abs(adj.speed - 1) > 0.001) {
    vf.push(`setpts=PTS/${adj.speed.toFixed(3)}`);
  }

  if (forceNormalize) {
    vf.push("fps=30");
  }

  return vf;
}

function buildClipAudioFilters(adj: ClipAdjustments): string[] {
  const af: string[] = [];
  if (Math.abs(adj.speed - 1) > 0.001) {
    const safeSpeed = Math.max(0.5, Math.min(2.0, adj.speed));
    af.push(`atempo=${safeSpeed.toFixed(3)}`);
  }
  const clampedVol = Math.max(0, Math.min(1, adj.volume));
  if (adj.muted) {
    af.push("volume=0");
  } else if (Math.abs(clampedVol - 1) > 0.001) {
    af.push(`volume=${clampedVol.toFixed(2)}`);
  }
  return af;
}

export function useFFmpeg() {
  const ffmpegRef = useRef<FFmpeg | null>(null);
  const opGenRef = useRef(0);
  const stepRef = useRef<{ current: number; total: number }>({
    current: 0,
    total: 1,
  });

  const [loaded, setLoaded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [exporting, setExporting] = useState(false);
  const [stage, setStage] = useState("");
  const [error, setError] = useState<string | null>(null);

  const clearError = useCallback(() => setError(null), []);

  const cancelExport = useCallback(() => {
    opGenRef.current += 1;
    const ffmpeg = ffmpegRef.current;
    ffmpegRef.current = null;
    if (ffmpeg) {
      try {
        ffmpeg.terminate();
      } catch {
        // Ignore termination errors
      }
    }
    setLoaded(false);
    setLoading(false);
    setExporting(false);
    setProgress(0);
    setStage("");
    setError("Export cancelled.");
  }, []);

  const load = useCallback(async (): Promise<boolean> => {
    if (loaded && ffmpegRef.current) return true;
    if (loading) return false;

    const myOp = ++opGenRef.current;
    const isStale = () => opGenRef.current !== myOp;

    setLoading(true);
    setError(null);
    setStage("Loading FFmpeg WebAssembly engine...");

    const classWorkerURL =
      typeof window !== "undefined"
        ? `${window.location.origin}/ffmpeg/worker/worker.js`
        : "/ffmpeg/worker/worker.js";

    const loadCandidate = async (
      baseUrl: string,
      withWorker: boolean
    ): Promise<FFmpeg | null> => {
      const coreURL = await toBlobURL(
        `${baseUrl}/ffmpeg-core.js`,
        "text/javascript"
      );
      if (isStale()) return null;
      const wasmURL = await toBlobURL(
        `${baseUrl}/ffmpeg-core.wasm`,
        "application/wasm"
      );
      if (isStale()) return null;

      let workerURL: string | undefined;
      if (withWorker) {
        workerURL = await toBlobURL(
          `${baseUrl}/ffmpeg-core.worker.js`,
          "text/javascript"
        );
        if (isStale()) return null;
      }

      const candidateFfmpeg = new FFmpeg();
      ffmpegRef.current = candidateFfmpeg;
      candidateFfmpeg.on("progress", ({ progress: p }) => {
        if (ffmpegRef.current !== candidateFfmpeg) return;
        const clamped = Math.min(1, Math.max(0, isFinite(p) ? p : 0));
        const { current, total } = stepRef.current;
        const overall = Math.round(
          ((current + clamped) / Math.max(1, total)) * 100
        );
        setProgress(Math.min(99, Math.max(0, overall)));
      });

      try {
        await candidateFfmpeg.load({
          classWorkerURL,
          coreURL,
          wasmURL,
          ...(workerURL ? { workerURL } : {}),
        });
      } catch (err) {
        try {
          candidateFfmpeg.terminate();
        } catch {
          // Ignore
        }
        if (ffmpegRef.current === candidateFfmpeg) {
          ffmpegRef.current = null;
        }
        throw err;
      }

      if (isStale()) {
        try {
          candidateFfmpeg.terminate();
        } catch {
          // Ignore
        }
        return null;
      }
      return candidateFfmpeg;
    };

    try {
      const canUseMT =
        typeof window !== "undefined" &&
        window.crossOriginIsolated &&
        typeof SharedArrayBuffer !== "undefined";

      const candidates: Array<{ url: string; withWorker: boolean }> = canUseMT
        ? [
            { url: LOCAL_CORE_MT_URL, withWorker: true },
            { url: LOCAL_CORE_ST_URL, withWorker: false },
            { url: CDN_CORE_MT_URL, withWorker: true },
            { url: CDN_CORE_ST_URL, withWorker: false },
          ]
        : [
            { url: LOCAL_CORE_ST_URL, withWorker: false },
            { url: CDN_CORE_ST_URL, withWorker: false },
          ];

      let loadedInstance: FFmpeg | null = null;
      let lastErr: unknown = null;
      for (const candidate of candidates) {
        if (isStale()) return false;
        try {
          loadedInstance = await loadCandidate(
            candidate.url,
            candidate.withWorker
          );
          if (loadedInstance) break;
        } catch (err) {
          lastErr = err;
        }
      }

      if (!loadedInstance) {
        if (isStale()) return false;
        throw lastErr instanceof Error
          ? lastErr
          : new Error("Failed to load FFmpeg core assets");
      }

      setLoaded(true);
      return true;
    } catch (err) {
      if (isStale()) return false;
      const message =
        err instanceof Error ? err.message : "Failed to load FFmpeg engine";
      setError(`FFmpeg failed to initialize: ${message}`);
      return false;
    } finally {
      if (!isStale()) {
        setLoading(false);
        setStage("");
      }
    }
  }, [loaded, loading]);

  const exportProject = useCallback(
    async (
      segments: ClipExportSegment[],
      options: ExportOptions
    ): Promise<Blob | null> => {
      const localFfmpeg = ffmpegRef.current;
      if (!localFfmpeg || segments.length === 0) return null;

      const myOp = ++opGenRef.current;
      const isStale = () =>
        opGenRef.current !== myOp || ffmpegRef.current !== localFfmpeg;

      setExporting(true);
      setProgress(0);
      setError(null);

      const createdFiles = new Set<string>();
      const trackFile = (name: string) => createdFiles.add(name);
      let resultBlob: Blob | null = null;

      try {
        const { preset } = options;
        const { ext, mimeType } = getExportFileMeta(preset.format);
        const crf = getCrfForQuality(preset.quality);
        const needsEffects = hasActiveEffects(options);
        const anyClipAdjusted = segments.some((s) =>
          hasClipAdjustments(s.clip.adjustments)
        );
        const nonDefaultPreset = hasNonDefaultPreset(preset);

        const keptGlobalRanges: TimeInterval[] = segments.map((s) => ({
          start: s.globalStart,
          end: s.globalEnd,
          speed: s.clip.adjustments.speed,
        }));

        const maxGlobalEnd = segments.reduce(
          (max, s) => Math.max(max, s.globalEnd),
          0
        );

        const totalOutputDuration = segments.reduce((acc, s) => {
          const speed = Math.max(0.5, Math.min(2, s.clip.adjustments.speed));
          return acc + Math.max(0, (s.end - s.start) / speed);
        }, 0);

        // Write unique source files to virtual FS
        setStage("Loading source clips into memory...");
        const clipFileMap = new Map<string, string>();
        let clipIndex = 0;
        for (const seg of segments) {
          if (isStale()) return null;
          if (!clipFileMap.has(seg.clip.id)) {
            const inputName = `input_${clipIndex++}.mp4`;
            const data = await fetchFile(seg.clip.file);
            if (isStale()) return null;
            await localFfmpeg.writeFile(inputName, data);
            if (isStale()) return null;
            trackFile(inputName);
            clipFileMap.set(seg.clip.id, inputName);
          }
        }

        // Dedicated audio-only pipeline for MP3 exports (avoids libx264 video transcode)
        if (preset.format === "mp3") {
          const mp3Q =
            preset.quality === "high"
              ? "2"
              : preset.quality === "low"
                ? "6"
                : "4";
          const totalSteps =
            segments.length + (segments.length > 1 ? 1 : 0) + 1;
          stepRef.current = { current: 0, total: Math.max(1, totalSteps) };

          const audioParts: string[] = [];
          for (let i = 0; i < segments.length; i++) {
            if (isStale()) return null;
            const seg = segments[i];
            const segDuration = Math.max(0.05, seg.end - seg.start);
            const adj = seg.clip.adjustments;
            const outSegDuration = segDuration / Math.max(0.5, adj.speed);
            const inputName = clipFileMap.get(seg.clip.id)!;
            const partName = `apart_${i}.m4a`;
            audioParts.push(partName);
            trackFile(partName);

            stepRef.current = { current: i, total: totalSteps };
            setStage(
              `Extracting audio segment ${i + 1} of ${segments.length}...`
            );

            const afList = buildClipAudioFilters(adj);
            const afArgs = afList.length > 0 ? ["-af", afList.join(",")] : [];
            let code = await localFfmpeg.exec([
              "-ss",
              seg.start.toFixed(3),
              "-t",
              segDuration.toFixed(3),
              "-i",
              inputName,
              "-vn",
              "-map",
              "0:a:0",
              ...afArgs,
              "-c:a",
              "aac",
              "-ar",
              "48000",
              "-ac",
              "2",
              "-b:a",
              "192k",
              partName,
            ]);
            if (isStale()) return null;

            // Silent audio fallback if source clip has no audio track
            if (code !== 0) {
              code = await localFfmpeg.exec([
                "-f",
                "lavfi",
                "-t",
                outSegDuration.toFixed(3),
                "-i",
                "anullsrc=channel_layout=stereo:sample_rate=48000",
                "-c:a",
                "aac",
                "-ar",
                "48000",
                "-ac",
                "2",
                "-b:a",
                "192k",
                partName,
              ]);
              if (isStale()) return null;
            }
            if (code !== 0) {
              throw new Error(
                `Audio extraction failed on segment ${i + 1} (exit code ${code})`
              );
            }
          }

          let baseAudio = audioParts[0];
          if (audioParts.length > 1) {
            stepRef.current = { current: segments.length, total: totalSteps };
            setStage("Merging audio segments...");
            const concatList = audioParts.map((p) => `file '${p}'`).join("\n");
            await localFfmpeg.writeFile(
              "aconcat.txt",
              new TextEncoder().encode(concatList)
            );
            if (isStale()) return null;
            trackFile("aconcat.txt");
            trackFile("base_audio.m4a");
            const code = await localFfmpeg.exec([
              "-f",
              "concat",
              "-safe",
              "0",
              "-i",
              "aconcat.txt",
              "-c",
              "copy",
              "base_audio.m4a",
            ]);
            if (isStale()) return null;
            if (code !== 0) {
              throw new Error(`Audio concat failed (exit code ${code})`);
            }
            baseAudio = "base_audio.m4a";
          }

          stepRef.current = { current: totalSteps - 1, total: totalSteps };
          setStage("Encoding MP3 audio...");

          // Optional background audio overlay & audio fades
          let bgWindow: { start: number; duration: number } | null = null;
          if (options.audioOverlay) {
            const rawEnd =
              options.audioOverlay.endTime !== null
                ? options.audioOverlay.endTime
                : maxGlobalEnd;
            const mapped = mapIntervalToKeptIntervals(
              options.audioOverlay.startTime,
              rawEnd,
              keptGlobalRanges
            );
            if (mapped.length > 0) {
              const sOut = mapped[0].start;
              const eOut = mapped[mapped.length - 1].end;
              if (eOut - sOut > 0.005) {
                const audioData = await fetchFile(options.audioOverlay.file);
                if (isStale()) return null;
                await localFfmpeg.writeFile("bg_audio.mp3", audioData);
                if (isStale()) return null;
                trackFile("bg_audio.mp3");
                bgWindow = { start: sOut, duration: eOut - sOut };
              }
            }
          }

          const aFadeList: string[] = [];
          if (
            options.transitions.fadeInDuration > 0 &&
            options.transitions.audioFadeIn
          ) {
            aFadeList.push(
              `afade=t=in:st=0:d=${options.transitions.fadeInDuration.toFixed(2)}`
            );
          }
          if (
            options.transitions.fadeOutDuration > 0 &&
            options.transitions.audioFadeOut
          ) {
            const fadeOutStart = Math.max(
              0,
              totalOutputDuration - options.transitions.fadeOutDuration
            );
            aFadeList.push(
              `afade=t=out:st=${fadeOutStart.toFixed(3)}:d=${options.transitions.fadeOutDuration.toFixed(2)}`
            );
          }

          trackFile("output.mp3");
          const mp3Args: string[] = ["-i", baseAudio];

          if (bgWindow && options.audioOverlay) {
            mp3Args.push("-stream_loop", "-1", "-i", "bg_audio.mp3");
            const baseBgVol = options.audioOverlay.volume.toFixed(2);
            const delayMs = Math.round(bgWindow.start * 1000);
            const delayFilter =
              delayMs > 10 ? `,adelay=${delayMs}|${delayMs}` : "";
            const aParts: string[] = [
              `[1:a]volume=${baseBgVol},atrim=0:${bgWindow.duration.toFixed(3)},asetpts=PTS-STARTPTS${delayFilter}[bg_a]`,
            ];
            const mixOut = aFadeList.length > 0 ? "[amixed]" : "[aout]";
            if (options.audioOverlay.ducking) {
              const ratio = (1 + options.audioOverlay.duckAmount * 14).toFixed(
                1
              );
              aParts.push(`[0:a]asplit=2[voice][sc]`);
              aParts.push(
                `[bg_a][sc]sidechaincompress=threshold=0.05:ratio=${ratio}:attack=20:release=250:makeup=1[bg_ducked]`
              );
              aParts.push(
                `[voice][bg_ducked]amix=inputs=2:duration=first:normalize=0:dropout_transition=2${mixOut}`
              );
            } else {
              aParts.push(
                `[0:a][bg_a]amix=inputs=2:duration=first:normalize=0:dropout_transition=2${mixOut}`
              );
            }
            if (aFadeList.length > 0) {
              aParts.push(`[amixed]${aFadeList.join(",")}[aout]`);
            }
            mp3Args.push("-filter_complex", aParts.join(";"), "-map", "[aout]");
          } else if (aFadeList.length > 0) {
            mp3Args.push("-af", aFadeList.join(","));
          }

          mp3Args.push(
            "-vn",
            "-c:a",
            "libmp3lame",
            "-q:a",
            mp3Q,
            "-t",
            totalOutputDuration.toFixed(3),
            "output.mp3"
          );

          const code = await localFfmpeg.exec(mp3Args);
          if (isStale()) return null;
          if (code !== 0) {
            throw new Error(`MP3 encoding failed (exit code ${code})`);
          }

          setProgress(100);
          setStage("Finalizing download...");
          const outputData = await localFfmpeg.readFile("output.mp3");
          if (isStale()) return null;
          const uint8 = outputData as Uint8Array;
          resultBlob = new Blob([new Uint8Array(uint8)], { type: mimeType });
        } else {
          // Video pipeline (MP4, WebM, GIF)
          const firstClip = segments[0].clip;
          const { width: targetW, height: targetH } = getTargetDimensions(
            firstClip.width,
            firstClip.height,
            preset.resolution,
            firstClip.adjustments.aspectRatio,
            firstClip.adjustments.rotation
          );

          const uniqueClipIds = new Set(segments.map((s) => s.clip.id));
          const hasMultipleClips = uniqueClipIds.size > 1;

          const shouldReencodeSegments =
            options.mode === "reencode" ||
            needsEffects ||
            hasMultipleClips ||
            anyClipAdjusted ||
            nonDefaultPreset;

          const needsFinalFormatPass = preset.format !== "mp4";
          const totalSteps =
            segments.length +
            (segments.length > 1 ? 1 : 0) +
            (needsEffects ? 1 : 0) +
            (needsFinalFormatPass ? 1 : 0);
          stepRef.current = { current: 0, total: Math.max(1, totalSteps) };

          let mp4ResultFile = "output.mp4";

          if (
            segments.length === 1 &&
            !needsEffects &&
            !anyClipAdjusted &&
            !nonDefaultPreset
          ) {
            const seg = segments[0];
            const inputName = clipFileMap.get(seg.clip.id)!;
            setStage(
              options.mode === "reencode"
                ? "Re-encoding trimmed video..."
                : "Trimming video (stream copy)..."
            );

            const args =
              options.mode === "reencode"
                ? [
                    "-ss",
                    seg.start.toFixed(3),
                    "-to",
                    seg.end.toFixed(3),
                    "-i",
                    inputName,
                    "-vf",
                    "scale=trunc(iw/2)*2:trunc(ih/2)*2",
                    "-c:v",
                    "libx264",
                    "-preset",
                    "ultrafast",
                    "-crf",
                    String(crf),
                    "-pix_fmt",
                    "yuv420p",
                    "-c:a",
                    "aac",
                    "-b:a",
                    "128k",
                    "-movflags",
                    "+faststart",
                    "output.mp4",
                  ]
                : [
                    "-i",
                    inputName,
                    "-ss",
                    seg.start.toFixed(3),
                    "-to",
                    seg.end.toFixed(3),
                    "-c",
                    "copy",
                    "-avoid_negative_ts",
                    "make_zero",
                    "output.mp4",
                  ];

            trackFile("output.mp4");
            const code = await localFfmpeg.exec(args);
            if (isStale()) return null;
            if (code !== 0) {
              throw new Error(`FFmpeg trim failed with exit code ${code}`);
            }
          } else {
            const partNames: string[] = [];

            for (let i = 0; i < segments.length; i++) {
              if (isStale()) return null;
              const seg = segments[i];
              const segDuration = Math.max(0.05, seg.end - seg.start);
              const adj = seg.clip.adjustments;
              const outSegDuration = segDuration / Math.max(0.5, adj.speed);
              const inputName = clipFileMap.get(seg.clip.id)!;
              const partName = `part_${i}.mp4`;
              partNames.push(partName);
              trackFile(partName);

              stepRef.current = { current: i, total: totalSteps };
              setStage(`Processing segment ${i + 1} of ${segments.length}...`);

              if (shouldReencodeSegments) {
                const forceNorm =
                  hasMultipleClips || preset.resolution !== "original";
                const vfList = buildClipVideoFilters(
                  adj,
                  targetW,
                  targetH,
                  forceNorm
                );
                const afList = buildClipAudioFilters(adj);

                const videoFilterArgs =
                  vfList.length > 0 ? ["-vf", vfList.join(",")] : [];
                const timescaleArgs = hasMultipleClips
                  ? ["-video_track_timescale", "30000"]
                  : [];
                const audioFilterArgs =
                  afList.length > 0 ? ["-af", afList.join(",")] : [];

                const commonVideoArgs = [
                  ...videoFilterArgs,
                  ...timescaleArgs,
                  "-c:v",
                  "libx264",
                  "-preset",
                  "ultrafast",
                  "-crf",
                  String(crf),
                  "-pix_fmt",
                  "yuv420p",
                ];

                const withAudioArgs = [
                  "-ss",
                  seg.start.toFixed(3),
                  "-t",
                  segDuration.toFixed(3),
                  "-i",
                  inputName,
                  "-map",
                  "0:v:0",
                  "-map",
                  "0:a:0",
                  ...commonVideoArgs,
                  ...audioFilterArgs,
                  "-c:a",
                  "aac",
                  "-ar",
                  "48000",
                  "-ac",
                  "2",
                  "-b:a",
                  "128k",
                  partName,
                ];

                let code = await localFfmpeg.exec(withAudioArgs);
                if (isStale()) return null;

                if (code !== 0) {
                  const fallbackArgs = hasMultipleClips
                    ? [
                        "-ss",
                        seg.start.toFixed(3),
                        "-t",
                        segDuration.toFixed(3),
                        "-i",
                        inputName,
                        "-f",
                        "lavfi",
                        "-t",
                        outSegDuration.toFixed(3),
                        "-i",
                        "anullsrc=channel_layout=stereo:sample_rate=48000",
                        "-map",
                        "0:v:0",
                        "-map",
                        "1:a:0",
                        ...commonVideoArgs,
                        "-c:a",
                        "aac",
                        "-ar",
                        "48000",
                        "-ac",
                        "2",
                        "-b:a",
                        "128k",
                        "-t",
                        outSegDuration.toFixed(3),
                        partName,
                      ]
                    : [
                        "-ss",
                        seg.start.toFixed(3),
                        "-t",
                        segDuration.toFixed(3),
                        "-i",
                        inputName,
                        "-map",
                        "0:v:0",
                        ...commonVideoArgs,
                        "-an",
                        partName,
                      ];

                  code = await localFfmpeg.exec(fallbackArgs);
                  if (isStale()) return null;
                }

                if (code !== 0) {
                  throw new Error(
                    `FFmpeg failed on segment ${i + 1} (exit code ${code})`
                  );
                }
              } else {
                const code = await localFfmpeg.exec([
                  "-i",
                  inputName,
                  "-ss",
                  seg.start.toFixed(3),
                  "-to",
                  seg.end.toFixed(3),
                  "-c",
                  "copy",
                  "-avoid_negative_ts",
                  "make_zero",
                  partName,
                ]);
                if (isStale()) return null;
                if (code !== 0) {
                  throw new Error(
                    `FFmpeg failed on segment ${i + 1} (exit code ${code})`
                  );
                }
              }
            }

            let baseFile = partNames[0];
            if (partNames.length > 1) {
              stepRef.current = {
                current: segments.length,
                total: totalSteps,
              };
              setStage("Merging clips...");
              const concatList = partNames
                .map((p) => `file '${p}'`)
                .join("\n");
              await localFfmpeg.writeFile(
                "concat.txt",
                new TextEncoder().encode(concatList)
              );
              if (isStale()) return null;
              trackFile("concat.txt");

              const mergedTarget =
                needsEffects || needsFinalFormatPass
                  ? "base.mp4"
                  : "output.mp4";
              trackFile(mergedTarget);
              const code = await localFfmpeg.exec([
                "-f",
                "concat",
                "-safe",
                "0",
                "-i",
                "concat.txt",
                "-c",
                "copy",
                mergedTarget,
              ]);
              if (isStale()) return null;
              if (code !== 0) {
                throw new Error(`FFmpeg concat failed (exit code ${code})`);
              }
              baseFile = mergedTarget;
            }

            if (needsEffects) {
              stepRef.current = {
                current: segments.length + (segments.length > 1 ? 1 : 0),
                total: totalSteps,
              };
              setStage("Applying transitions, audio & visual overlays...");

              const extraInputArgs: string[] = [];
              let nextInputIdx = 1;

              let audioInputIdx: number | null = null;
              let audioWindowOut: { start: number; duration: number } | null =
                null;
              if (options.audioOverlay) {
                const rawEnd =
                  options.audioOverlay.endTime !== null
                    ? options.audioOverlay.endTime
                    : maxGlobalEnd;
                const mappedAudio = mapIntervalToKeptIntervals(
                  options.audioOverlay.startTime,
                  rawEnd,
                  keptGlobalRanges
                );
                if (mappedAudio.length > 0) {
                  const startOut = mappedAudio[0].start;
                  const endOut = mappedAudio[mappedAudio.length - 1].end;
                  const playDur = endOut - startOut;
                  if (playDur > 0.005) {
                    const audioData = await fetchFile(
                      options.audioOverlay.file
                    );
                    if (isStale()) return null;
                    await localFfmpeg.writeFile("bg_audio.mp3", audioData);
                    if (isStale()) return null;
                    trackFile("bg_audio.mp3");
                    extraInputArgs.push(
                      "-stream_loop",
                      "-1",
                      "-i",
                      "bg_audio.mp3"
                    );
                    audioInputIdx = nextInputIdx++;
                    audioWindowOut = { start: startOut, duration: playDur };
                  }
                }
              }

              let watermarkInputIdx: number | null = null;
              let watermarkIsImage = false;
              if (options.watermark.enabled) {
                if (options.watermark.imageFile) {
                  const wmData = await fetchFile(options.watermark.imageFile);
                  if (isStale()) return null;
                  await localFfmpeg.writeFile("watermark.png", wmData);
                  if (isStale()) return null;
                  trackFile("watermark.png");
                  extraInputArgs.push("-i", "watermark.png");
                  watermarkInputIdx = nextInputIdx++;
                  watermarkIsImage = true;
                } else if (options.watermark.text.trim()) {
                  const png = await renderTextWatermarkToPng(
                    options.watermark.text.trim(),
                    targetW,
                    targetH,
                    options.watermark.position,
                    options.watermark.opacity
                  );
                  if (isStale()) return null;
                  await localFfmpeg.writeFile("watermark.png", png);
                  if (isStale()) return null;
                  trackFile("watermark.png");
                  extraInputArgs.push("-i", "watermark.png");
                  watermarkInputIdx = nextInputIdx++;
                  watermarkIsImage = false;
                }
              }

              const activeCaptions = options.textOverlays
                .filter(
                  (c) => c.text.trim().length > 0 && c.endTime > c.startTime
                )
                .map((cap) => ({
                  cap,
                  intervals: mapIntervalToKeptIntervals(
                    cap.startTime,
                    cap.endTime,
                    keptGlobalRanges
                  ),
                }))
                .filter((entry) => entry.intervals.length > 0);

              const captionInputs: { idx: number; intervals: TimeInterval[] }[] =
                [];
              for (let i = 0; i < activeCaptions.length; i++) {
                const { cap, intervals } = activeCaptions[i];
                const png = await renderCaptionToPng(
                  cap.text,
                  targetW,
                  targetH,
                  cap.position,
                  cap.fontSize,
                  cap.color
                );
                if (isStale()) return null;
                const capFile = `caption_${i}.png`;
                await localFfmpeg.writeFile(capFile, png);
                if (isStale()) return null;
                trackFile(capFile);
                extraInputArgs.push("-i", capFile);
                captionInputs.push({
                  idx: nextInputIdx++,
                  intervals,
                });
              }

              const filterParts: string[] = [];
              let currentVideo = "[0:v]";
              let vStep = 0;

              const vFadeFilters: string[] = [];
              if (options.transitions.fadeInDuration > 0) {
                vFadeFilters.push(
                  `fade=t=in:st=0:d=${options.transitions.fadeInDuration.toFixed(2)}`
                );
              }
              if (options.transitions.fadeOutDuration > 0) {
                const fadeOutStart = Math.max(
                  0,
                  totalOutputDuration - options.transitions.fadeOutDuration
                );
                vFadeFilters.push(
                  `fade=t=out:st=${fadeOutStart.toFixed(3)}:d=${options.transitions.fadeOutDuration.toFixed(2)}`
                );
              }
              if (vFadeFilters.length > 0) {
                const nextV = `[v${++vStep}]`;
                filterParts.push(
                  `${currentVideo}${vFadeFilters.join(",")}${nextV}`
                );
                currentVideo = nextV;
              }

              if (watermarkInputIdx !== null) {
                const nextV = `[v${++vStep}]`;
                if (watermarkIsImage) {
                  const maxWmWidth = Math.max(32, Math.round(targetW * 0.22));
                  const coords = getWatermarkOverlayCoords(
                    options.watermark.position
                  );
                  filterParts.push(
                    `[${watermarkInputIdx}:v]scale='min(${maxWmWidth},iw)':-1,format=rgba,colorchannelmixer=aa=${options.watermark.opacity.toFixed(2)}[wm]`
                  );
                  filterParts.push(
                    `${currentVideo}[wm]overlay=${coords}${nextV}`
                  );
                } else {
                  filterParts.push(
                    `${currentVideo}[${watermarkInputIdx}:v]overlay=0:0${nextV}`
                  );
                }
                currentVideo = nextV;
              }

              for (const cap of captionInputs) {
                const nextV = `[v${++vStep}]`;
                const enableExpr = cap.intervals
                  .map(
                    (iv) =>
                      `between(t,${iv.start.toFixed(3)},${iv.end.toFixed(3)})`
                  )
                  .join("+");
                filterParts.push(
                  `${currentVideo}[${cap.idx}:v]overlay=0:0:enable='${enableExpr}'${nextV}`
                );
                currentVideo = nextV;
              }

              const buildAudioFilter = (videoHasAudio: boolean) => {
                const aParts: string[] = [];
                let currentAudio: string | null = null;

                const aFadeList: string[] = [];
                if (
                  options.transitions.fadeInDuration > 0 &&
                  options.transitions.audioFadeIn
                ) {
                  aFadeList.push(
                    `afade=t=in:st=0:d=${options.transitions.fadeInDuration.toFixed(2)}`
                  );
                }
                if (
                  options.transitions.fadeOutDuration > 0 &&
                  options.transitions.audioFadeOut
                ) {
                  const fadeOutStart = Math.max(
                    0,
                    totalOutputDuration - options.transitions.fadeOutDuration
                  );
                  aFadeList.push(
                    `afade=t=out:st=${fadeOutStart.toFixed(3)}:d=${options.transitions.fadeOutDuration.toFixed(2)}`
                  );
                }

                if (
                  audioInputIdx !== null &&
                  audioWindowOut !== null &&
                  options.audioOverlay
                ) {
                  const baseBgVol = options.audioOverlay.volume.toFixed(2);
                  const delayMs = Math.round(audioWindowOut.start * 1000);
                  const delayFilter =
                    delayMs > 10 ? `,adelay=${delayMs}|${delayMs}` : "";

                  if (videoHasAudio) {
                    aParts.push(
                      `[${audioInputIdx}:a]volume=${baseBgVol},atrim=0:${audioWindowOut.duration.toFixed(3)},asetpts=PTS-STARTPTS${delayFilter}[bg_a]`
                    );
                    const mixOut = aFadeList.length > 0 ? "[amixed]" : "[aout]";

                    if (options.audioOverlay.ducking) {
                      const ratio = (
                        1 +
                        options.audioOverlay.duckAmount * 14
                      ).toFixed(1);
                      aParts.push(`[0:a]asplit=2[voice][sc]`);
                      aParts.push(
                        `[bg_a][sc]sidechaincompress=threshold=0.05:ratio=${ratio}:attack=20:release=250:makeup=1[bg_ducked]`
                      );
                      aParts.push(
                        `[voice][bg_ducked]amix=inputs=2:duration=first:normalize=0:dropout_transition=2${mixOut}`
                      );
                    } else {
                      aParts.push(
                        `[0:a][bg_a]amix=inputs=2:duration=first:normalize=0:dropout_transition=2${mixOut}`
                      );
                    }

                    if (aFadeList.length > 0) {
                      aParts.push(`[amixed]${aFadeList.join(",")}[aout]`);
                    }
                    currentAudio = "[aout]";
                  } else {
                    const bgChain = [
                      `volume=${baseBgVol}`,
                      `atrim=0:${audioWindowOut.duration.toFixed(3)}`,
                      `asetpts=PTS-STARTPTS`,
                      ...(delayMs > 10 ? [`adelay=${delayMs}|${delayMs}`] : []),
                      ...aFadeList,
                    ];
                    aParts.push(
                      `[${audioInputIdx}:a]${bgChain.join(",")}[aout]`
                    );
                    currentAudio = "[aout]";
                  }
                } else if (videoHasAudio && aFadeList.length > 0) {
                  aParts.push(`[0:a]${aFadeList.join(",")}[aout]`);
                  currentAudio = "[aout]";
                }

                return { aParts, currentAudio };
              };

              const effectsOutFile = needsFinalFormatPass
                ? "effects.mp4"
                : "output.mp4";
              trackFile(effectsOutFile);

              const runEffectsPass = async (videoHasAudio: boolean) => {
                const { aParts, currentAudio } =
                  buildAudioFilter(videoHasAudio);
                const allFilters = [...filterParts, ...aParts];
                const args: string[] = ["-i", baseFile, ...extraInputArgs];

                if (allFilters.length > 0) {
                  args.push("-filter_complex", allFilters.join(";"));
                }

                if (vStep > 0) {
                  args.push("-map", currentVideo);
                } else {
                  args.push("-map", "0:v:0");
                }

                if (currentAudio) {
                  args.push("-map", currentAudio);
                } else if (videoHasAudio) {
                  args.push("-map", "0:a?");
                }

                args.push(
                  "-c:v",
                  "libx264",
                  "-preset",
                  "ultrafast",
                  "-crf",
                  String(crf),
                  "-pix_fmt",
                  "yuv420p"
                );

                if (currentAudio || videoHasAudio) {
                  args.push("-c:a", "aac", "-b:a", "128k");
                } else {
                  args.push("-an");
                }

                args.push(
                  "-t",
                  totalOutputDuration.toFixed(3),
                  "-movflags",
                  "+faststart",
                  effectsOutFile
                );
                return localFfmpeg.exec(args);
              };

              let code = await runEffectsPass(true);
              if (isStale()) return null;
              if (code !== 0) {
                code = await runEffectsPass(false);
                if (isStale()) return null;
              }
              if (code !== 0) {
                throw new Error(
                  `FFmpeg effects pass failed with exit code ${code}`
                );
              }
              mp4ResultFile = effectsOutFile;
            } else {
              mp4ResultFile = baseFile;
            }
          }

          let finalFile = mp4ResultFile;
          if (needsFinalFormatPass) {
            stepRef.current = { current: totalSteps - 1, total: totalSteps };
            finalFile = `output.${ext}`;
            trackFile(finalFile);

            if (preset.format === "webm") {
              setStage("Encoding WebM video...");
              const code = await localFfmpeg.exec([
                "-i",
                mp4ResultFile,
                "-c:v",
                "libvpx",
                "-crf",
                String(crf),
                "-b:v",
                preset.quality === "high"
                  ? "2M"
                  : preset.quality === "low"
                    ? "600k"
                    : "1M",
                "-c:a",
                "libvorbis",
                finalFile,
              ]);
              if (isStale()) return null;
              if (code !== 0) {
                throw new Error(`WebM encoding failed (exit code ${code})`);
              }
            } else if (preset.format === "gif") {
              setStage("Generating animated GIF...");
              const gifWidth = Math.min(480, targetW);
              const code = await localFfmpeg.exec([
                "-i",
                mp4ResultFile,
                "-vf",
                `fps=12,scale=${gifWidth}:-1:flags=lanczos,split[s0][s1];[s0]palettegen[p];[s1][p]paletteuse`,
                "-loop",
                "0",
                finalFile,
              ]);
              if (isStale()) return null;
              if (code !== 0) {
                throw new Error(`GIF encoding failed (exit code ${code})`);
              }
            }
          }

          if (isStale()) return null;

          setProgress(100);
          setStage("Finalizing download...");
          const outputData = await localFfmpeg.readFile(finalFile);
          if (isStale()) return null;
          const uint8 = outputData as Uint8Array;
          resultBlob = new Blob([new Uint8Array(uint8)], { type: mimeType });
        }
      } catch (err) {
        if (!isStale()) {
          const message =
            err instanceof Error ? err.message : "Export failed unexpectedly";
          setError(message);
        }
        resultBlob = null;
      } finally {
        for (const fileName of createdFiles) {
          if (isStale()) break;
          try {
            await localFfmpeg.deleteFile(fileName);
          } catch {
            // Ignore cleanup errors
          }
        }
        // Recheck token after awaited cleanup so we never overwrite a newer operation's state
        if (!isStale()) {
          setExporting(false);
          setProgress(0);
          setStage("");
        }
      }

      // Recheck token before returning Blob so a cancelled export is never downloaded
      return isStale() ? null : resultBlob;
    },
    []
  );

  return {
    loaded,
    loading,
    load,
    progress,
    exporting,
    stage,
    error,
    clearError,
    cancelExport,
    exportProject,
  };
}
