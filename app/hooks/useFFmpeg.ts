"use client";

import { useState, useRef, useCallback } from "react";
import { FFmpeg } from "@ffmpeg/ffmpeg";
import { fetchFile, toBlobURL } from "@ffmpeg/util";
import {
  hasActiveEffects,
  type ClipExportSegment,
  type ExportOptions,
  type WatermarkPosition,
} from "../types/editor";
import {
  renderCaptionToPng,
  renderTextWatermarkToPng,
} from "../utils/mediaAnalysis";

const CORE_MT_URL = "https://unpkg.com/@ffmpeg/core-mt@0.12.6/dist/esm";
const CORE_ST_URL = "https://unpkg.com/@ffmpeg/core@0.12.6/dist/esm";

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

export function useFFmpeg() {
  const ffmpegRef = useRef<FFmpeg | null>(null);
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

  const load = useCallback(async (): Promise<boolean> => {
    if (loaded && ffmpegRef.current) return true;
    if (loading) return false;

    setLoading(true);
    setError(null);
    setStage("Loading FFmpeg WebAssembly engine...");

    try {
      const ffmpeg = new FFmpeg();
      ffmpegRef.current = ffmpeg;

      ffmpeg.on("progress", ({ progress: p }) => {
        const clamped = Math.min(1, Math.max(0, isFinite(p) ? p : 0));
        const { current, total } = stepRef.current;
        const overall = Math.round(((current + clamped) / Math.max(1, total)) * 100);
        setProgress(Math.min(99, Math.max(0, overall)));
      });

      const canUseMT =
        typeof window !== "undefined" &&
        window.crossOriginIsolated &&
        typeof SharedArrayBuffer !== "undefined";

      if (canUseMT) {
        try {
          await ffmpeg.load({
            coreURL: await toBlobURL(
              `${CORE_MT_URL}/ffmpeg-core.js`,
              "text/javascript"
            ),
            wasmURL: await toBlobURL(
              `${CORE_MT_URL}/ffmpeg-core.wasm`,
              "application/wasm"
            ),
            workerURL: await toBlobURL(
              `${CORE_MT_URL}/ffmpeg-core.worker.js`,
              "text/javascript"
            ),
          });
        } catch {
          // Fallback to single-threaded core if multi-threaded worker fails
          await ffmpeg.load({
            coreURL: await toBlobURL(
              `${CORE_ST_URL}/ffmpeg-core.js`,
              "text/javascript"
            ),
            wasmURL: await toBlobURL(
              `${CORE_ST_URL}/ffmpeg-core.wasm`,
              "application/wasm"
            ),
          });
        }
      } else {
        await ffmpeg.load({
          coreURL: await toBlobURL(
            `${CORE_ST_URL}/ffmpeg-core.js`,
            "text/javascript"
          ),
          wasmURL: await toBlobURL(
            `${CORE_ST_URL}/ffmpeg-core.wasm`,
            "application/wasm"
          ),
        });
      }

      setLoaded(true);
      return true;
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Failed to load FFmpeg engine";
      setError(`FFmpeg failed to initialize: ${message}`);
      ffmpegRef.current = null;
      return false;
    } finally {
      setLoading(false);
      setStage("");
    }
  }, [loaded, loading]);

  const exportProject = useCallback(
    async (
      segments: ClipExportSegment[],
      options: ExportOptions
    ): Promise<Blob | null> => {
      const ffmpeg = ffmpegRef.current;
      if (!ffmpeg || segments.length === 0) return null;

      setExporting(true);
      setProgress(0);
      setError(null);

      const createdFiles = new Set<string>();
      const trackFile = (name: string) => createdFiles.add(name);

      try {
        const needsEffects = hasActiveEffects(options);
        const firstClip = segments[0].clip;
        // Ensure even output dimensions for libx264
        const targetW =
          firstClip.width > 0 ? Math.floor(firstClip.width / 2) * 2 : 1280;
        const targetH =
          firstClip.height > 0 ? Math.floor(firstClip.height / 2) * 2 : 720;

        const hasMismatchedResolutions = segments.some(
          (s) =>
            s.clip.width > 0 &&
            s.clip.height > 0 &&
            (s.clip.width !== firstClip.width ||
              s.clip.height !== firstClip.height)
        );

        const shouldReencodeSegments =
          options.mode === "reencode" ||
          hasMismatchedResolutions ||
          (segments.length > 1 && needsEffects);

        const totalOutputDuration = segments.reduce(
          (acc, s) => acc + Math.max(0, s.end - s.start),
          0
        );

        // Calculate total steps for smooth progress bar
        const totalSteps =
          segments.length +
          (segments.length > 1 ? 1 : 0) +
          (needsEffects ? 1 : 0);
        stepRef.current = { current: 0, total: Math.max(1, totalSteps) };

        // Write unique source files to virtual FS
        setStage("Loading source clips into memory...");
        const clipFileMap = new Map<string, string>();
        let clipIndex = 0;
        for (const seg of segments) {
          if (!clipFileMap.has(seg.clip.id)) {
            const inputName = `input_${clipIndex++}.mp4`;
            const data = await fetchFile(seg.clip.file);
            await ffmpeg.writeFile(inputName, data);
            trackFile(inputName);
            clipFileMap.set(seg.clip.id, inputName);
          }
        }

        // Fast path: single segment, no effects
        if (segments.length === 1 && !needsEffects) {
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
                  "-c:v",
                  "libx264",
                  "-preset",
                  "ultrafast",
                  "-crf",
                  "23",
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
          const code = await ffmpeg.exec(args);
          if (code !== 0) {
            throw new Error(`FFmpeg trim failed with exit code ${code}`);
          }
        } else {
          // Multi-segment or effects path
          const partNames: string[] = [];

          for (let i = 0; i < segments.length; i++) {
            const seg = segments[i];
            const inputName = clipFileMap.get(seg.clip.id)!;
            const partName = `part_${i}.mp4`;
            partNames.push(partName);
            trackFile(partName);

            stepRef.current = { current: i, total: totalSteps };
            setStage(
              `Processing segment ${i + 1} of ${segments.length}...`
            );

            const args = shouldReencodeSegments
              ? [
                  "-ss",
                  seg.start.toFixed(3),
                  "-to",
                  seg.end.toFixed(3),
                  "-i",
                  inputName,
                  ...(hasMismatchedResolutions
                    ? [
                        "-vf",
                        `scale=${targetW}:${targetH}:force_original_aspect_ratio=decrease,pad=${targetW}:${targetH}:(ow-iw)/2:(oh-ih)/2,setsar=1`,
                      ]
                    : []),
                  "-c:v",
                  "libx264",
                  "-preset",
                  "ultrafast",
                  "-crf",
                  "23",
                  "-pix_fmt",
                  "yuv420p",
                  "-c:a",
                  "aac",
                  "-ar",
                  "48000",
                  "-ac",
                  "2",
                  "-b:a",
                  "128k",
                  partName,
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
                  partName,
                ];

            const code = await ffmpeg.exec(args);
            if (code !== 0) {
              throw new Error(
                `FFmpeg failed on segment ${i + 1} (exit code ${code})`
              );
            }
          }

          let baseFile = partNames[0];
          if (partNames.length > 1) {
            stepRef.current = {
              current: segments.length,
              total: totalSteps,
            };
            setStage("Merging clips...");
            const concatList = partNames.map((p) => `file '${p}'`).join("\n");
            await ffmpeg.writeFile(
              "concat.txt",
              new TextEncoder().encode(concatList)
            );
            trackFile("concat.txt");

            const mergedTarget = needsEffects ? "base.mp4" : "output.mp4";
            trackFile(mergedTarget);
            const code = await ffmpeg.exec([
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
            if (code !== 0) {
              throw new Error(`FFmpeg concat failed (exit code ${code})`);
            }
            baseFile = mergedTarget;
          }

          if (needsEffects) {
            stepRef.current = {
              current: totalSteps - 1,
              total: totalSteps,
            };
            setStage("Applying transitions, audio & visual overlays...");

            const extraInputArgs: string[] = [];
            let nextInputIdx = 1;

            // Optional background audio
            let audioInputIdx: number | null = null;
            if (options.audioOverlay) {
              const audioData = await fetchFile(options.audioOverlay.file);
              await ffmpeg.writeFile("bg_audio.mp3", audioData);
              trackFile("bg_audio.mp3");
              extraInputArgs.push("-stream_loop", "-1", "-i", "bg_audio.mp3");
              audioInputIdx = nextInputIdx++;
            }

            // Optional watermark
            let watermarkInputIdx: number | null = null;
            let watermarkIsImage = false;
            if (options.watermark.enabled) {
              if (options.watermark.imageFile) {
                const wmData = await fetchFile(options.watermark.imageFile);
                await ffmpeg.writeFile("watermark.png", wmData);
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
                await ffmpeg.writeFile("watermark.png", png);
                trackFile("watermark.png");
                extraInputArgs.push("-i", "watermark.png");
                watermarkInputIdx = nextInputIdx++;
                watermarkIsImage = false;
              }
            }

            // Optional text captions (rendered as transparent PNG overlays)
            const activeCaptions = options.textOverlays.filter(
              (c) => c.text.trim().length > 0 && c.endTime > c.startTime
            );
            const captionInputs: { idx: number; start: number; end: number }[] =
              [];
            for (let i = 0; i < activeCaptions.length; i++) {
              const cap = activeCaptions[i];
              const png = await renderCaptionToPng(
                cap.text,
                targetW,
                targetH,
                cap.position,
                cap.fontSize,
                cap.color
              );
              const capFile = `caption_${i}.png`;
              await ffmpeg.writeFile(capFile, png);
              trackFile(capFile);
              extraInputArgs.push("-i", capFile);
              captionInputs.push({
                idx: nextInputIdx++,
                start: cap.startTime,
                end: cap.endTime,
              });
            }

            // Build video filter graph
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
                const maxWmWidth = Math.max(64, Math.round(targetW * 0.22));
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
              filterParts.push(
                `${currentVideo}[${cap.idx}:v]overlay=0:0:enable='between(t,${cap.start.toFixed(3)},${cap.end.toFixed(3)})'${nextV}`
              );
              currentVideo = nextV;
            }

            // Build audio filter graph (with fallback for videos without an audio track)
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

              if (audioInputIdx !== null && options.audioOverlay) {
                const bgVol = options.audioOverlay.ducking
                  ? Math.max(
                      0.05,
                      options.audioOverlay.volume *
                        (1 - options.audioOverlay.duckAmount * 0.7)
                    )
                  : options.audioOverlay.volume;

                if (videoHasAudio) {
                  aParts.push(
                    `[${audioInputIdx}:a]volume=${bgVol.toFixed(2)},atrim=0:${totalOutputDuration.toFixed(3)}[bg_a]`
                  );
                  const mixOut = aFadeList.length > 0 ? "[amixed]" : "[aout]";
                  aParts.push(
                    `[0:a][bg_a]amix=inputs=2:duration=first:dropout_transition=2${mixOut}`
                  );
                  if (aFadeList.length > 0) {
                    aParts.push(`[amixed]${aFadeList.join(",")}[aout]`);
                  }
                  currentAudio = "[aout]";
                } else {
                  const bgChain = [
                    `volume=${options.audioOverlay.volume.toFixed(2)}`,
                    `atrim=0:${totalOutputDuration.toFixed(3)}`,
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

            const runEffectsPass = async (videoHasAudio: boolean) => {
              const { aParts, currentAudio } = buildAudioFilter(videoHasAudio);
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
                "23",
                "-pix_fmt",
                "yuv420p"
              );

              if (currentAudio || videoHasAudio) {
                args.push("-c:a", "aac", "-b:a", "128k");
              } else {
                args.push("-an");
              }

              args.push("-shortest", "-movflags", "+faststart", "output.mp4");
              return ffmpeg.exec(args);
            };

            trackFile("output.mp4");
            let code = await runEffectsPass(true);
            if (code !== 0) {
              // Retry assuming source video has no audio stream
              code = await runEffectsPass(false);
            }
            if (code !== 0) {
              throw new Error(
                `FFmpeg effects pass failed with exit code ${code}`
              );
            }
          }
        }

        setProgress(100);
        setStage("Finalizing download...");
        const outputData = await ffmpeg.readFile("output.mp4");
        const uint8 = outputData as Uint8Array;
        return new Blob([new Uint8Array(uint8)], { type: "video/mp4" });
      } catch (err) {
        const message =
          err instanceof Error ? err.message : "Export failed unexpectedly";
        setError(message);
        return null;
      } finally {
        for (const fileName of createdFiles) {
          try {
            await ffmpeg.deleteFile(fileName);
          } catch {
            // Ignore cleanup errors for files that weren't created
          }
        }
        setExporting(false);
        setProgress(0);
        setStage("");
      }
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
    exportProject,
  };
}
