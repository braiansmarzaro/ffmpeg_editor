import { describe, it, expect } from "vitest";
import {
  DEFAULT_CLIP_ADJUSTMENTS,
  DEFAULT_EXPORT_PRESET,
  DEFAULT_TRANSITIONS,
  DEFAULT_WATERMARK,
  type Clip,
} from "../types/editor";
import { estimateDraftSizeBytes, serializeDraft } from "./draftStorage";

describe("draftStorage helpers", () => {
  const makeClip = (size: number): Clip => ({
    id: "clip-1",
    file: new File([new Uint8Array(size)], "sample.mp4", { type: "video/mp4" }),
    url: "blob:http://localhost:3000/1",
    name: "sample.mp4",
    duration: 4.5,
    width: 1280,
    height: 720,
    cuts: [1.5],
    removedSegments: [0],
    thumbnails: ["data:image/jpeg;base64,abc"],
    waveform: [0.1, 0.5],
    adjustments: { ...DEFAULT_CLIP_ADJUSTMENTS, speed: 1.5 },
  });

  it("estimates total draft size across clips, audio, and watermark", () => {
    const clip = makeClip(1000);
    const audio = {
      file: new File([new Uint8Array(500)], "bg.mp3", { type: "audio/mpeg" }),
      name: "bg.mp3",
      url: "blob:http://localhost:3000/2",
      volume: 0.4,
      ducking: true,
      duckAmount: 0.5,
      startTime: 0,
      endTime: null,
    };
    const watermark = {
      ...DEFAULT_WATERMARK,
      enabled: true,
      imageFile: new File([new Uint8Array(250)], "logo.png", {
        type: "image/png",
      }),
      imageUrl: "blob:http://localhost:3000/3",
    };

    expect(estimateDraftSizeBytes([clip], audio, watermark)).toBe(1750);
  });

  it("serializes project state while stripping transient object URLs and analysis caches", () => {
    const clip = makeClip(128);
    const draft = serializeDraft({
      projectName: "My Edit",
      exportMode: "copy",
      exportPreset: DEFAULT_EXPORT_PRESET,
      transitions: DEFAULT_TRANSITIONS,
      clips: [clip],
      audioOverlay: null,
      textOverlays: [
        {
          id: "cap-1",
          text: "Hello",
          startTime: 0.5,
          endTime: 2.0,
          position: "bottom",
          fontSize: 36,
          color: "#ffffff",
        },
      ],
      watermark: DEFAULT_WATERMARK,
    });

    expect(draft.projectName).toBe("My Edit");
    expect(draft.clips).toHaveLength(1);
    expect(draft.clips[0].cuts).toEqual([1.5]);
    expect(draft.clips[0].adjustments.speed).toBe(1.5);
    expect(draft.textOverlays).toHaveLength(1);
    expect(draft.savedAt).toBeGreaterThan(0);
    // Transient properties are excluded
    expect("url" in draft.clips[0]).toBe(false);
    expect("thumbnails" in draft.clips[0]).toBe(false);
  });
});
