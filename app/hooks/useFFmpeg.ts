"use client";

import { useState, useRef, useCallback } from "react";
import { FFmpeg } from "@ffmpeg/ffmpeg";
import { fetchFile, toBlobURL } from "@ffmpeg/util";

const BASE_URL = "https://unpkg.com/@ffmpeg/core@0.12.6/dist/esm";

export function useFFmpeg() {
  const ffmpegRef = useRef<FFmpeg | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [exporting, setExporting] = useState(false);

  const load = useCallback(async () => {
    if (loaded || loading) return;
    setLoading(true);

    const ffmpeg = new FFmpeg();
    ffmpegRef.current = ffmpeg;

    ffmpeg.on("progress", ({ progress: p }) => {
      setProgress(Math.round(p * 100));
    });

    await ffmpeg.load({
      coreURL: await toBlobURL(`${BASE_URL}/ffmpeg-core.js`, "text/javascript"),
      wasmURL: await toBlobURL(`${BASE_URL}/ffmpeg-core.wasm`, "application/wasm"),
      workerURL: await toBlobURL(`${BASE_URL}/ffmpeg-core.worker.js`, "text/javascript"),
    });

    setLoaded(true);
    setLoading(false);
  }, [loaded, loading]);

  const trim = useCallback(
    async (
      file: File,
      segments: { start: number; end: number }[]
    ): Promise<Blob | null> => {
      const ffmpeg = ffmpegRef.current;
      if (!ffmpeg || segments.length === 0) return null;

      setExporting(true);
      setProgress(0);

      try {
        const inputData = await fetchFile(file);
        await ffmpeg.writeFile("input.mp4", inputData);

        if (segments.length === 1) {
          // Single segment — simple trim
          const seg = segments[0];
          await ffmpeg.exec([
            "-i", "input.mp4",
            "-ss", seg.start.toFixed(3),
            "-to", seg.end.toFixed(3),
            "-c", "copy",
            "-avoid_negative_ts", "make_zero",
            "output.mp4",
          ]);
        } else {
          // Multiple segments — trim each then concat
          const partNames: string[] = [];
          for (let i = 0; i < segments.length; i++) {
            const seg = segments[i];
            const partName = `part${i}.mp4`;
            partNames.push(partName);
            await ffmpeg.exec([
              "-i", "input.mp4",
              "-ss", seg.start.toFixed(3),
              "-to", seg.end.toFixed(3),
              "-c", "copy",
              "-avoid_negative_ts", "make_zero",
              partName,
            ]);
          }

          // Write concat list
          const concatList = partNames.map((p) => `file '${p}'`).join("\n");
          await ffmpeg.writeFile(
            "concat.txt",
            new TextEncoder().encode(concatList)
          );

          await ffmpeg.exec([
            "-f", "concat",
            "-safe", "0",
            "-i", "concat.txt",
            "-c", "copy",
            "output.mp4",
          ]);

          // Cleanup parts
          for (const p of partNames) {
            await ffmpeg.deleteFile(p);
          }
          await ffmpeg.deleteFile("concat.txt");
        }

        const outputData = await ffmpeg.readFile("output.mp4");
        const uint8 = outputData as Uint8Array;
        const blob = new Blob([new Uint8Array(uint8)], { type: "video/mp4" });

        await ffmpeg.deleteFile("input.mp4");
        await ffmpeg.deleteFile("output.mp4");

        return blob;
      } finally {
        setExporting(false);
        setProgress(0);
      }
    },
    []
  );

  return { loaded, loading, load, progress, exporting, trim };
}
