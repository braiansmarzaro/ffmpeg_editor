"use client";

import { useState, useCallback, useRef } from "react";
import TopBar from "./components/TopBar";
import VideoPreview from "./components/VideoPreview";
import Timeline, { getSegments } from "./components/Timeline";
import ClipProperties from "./components/ClipProperties";
import DropZone from "./components/DropZone";
import { useFFmpeg } from "./hooks/useFFmpeg";

export default function Home() {
  const { loaded, loading, load, progress, exporting, trim } = useFFmpeg();

  const [file, setFile] = useState<File | null>(null);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [duration, setDuration] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);
  const [cuts, setCuts] = useState<number[]>([]);
  const [removedSegments, setRemovedSegments] = useState<Set<number>>(new Set());
  const [videoWidth, setVideoWidth] = useState(0);
  const [videoHeight, setVideoHeight] = useState(0);

  const videoRef = useRef<HTMLVideoElement | null>(null);

  const handleFileSelect = useCallback(
    (selectedFile: File) => {
      if (videoUrl) URL.revokeObjectURL(videoUrl);
      const url = URL.createObjectURL(selectedFile);
      setFile(selectedFile);
      setVideoUrl(url);
      setCurrentTime(0);
      setCuts([]);
      setRemovedSegments(new Set());
    },
    [videoUrl]
  );

  const handleDurationChange = useCallback((dur: number) => {
    setDuration(dur);
  }, []);

  const handleVideoRef = useCallback((ref: HTMLVideoElement | null) => {
    videoRef.current = ref;
    if (ref) {
      const onLoaded = () => {
        setVideoWidth(ref.videoWidth);
        setVideoHeight(ref.videoHeight);
      };
      ref.addEventListener("loadedmetadata", onLoaded);
      if (ref.readyState >= 1) onLoaded();
    }
  }, []);

  const handleSeek = useCallback((time: number) => {
    setCurrentTime(time);
    if (videoRef.current) {
      videoRef.current.currentTime = time;
    }
  }, []);

  const handleExport = useCallback(async () => {
    if (!file) return;

    if (!loaded) {
      await load();
    }

    const segments = getSegments(duration, cuts, removedSegments);
    const keptSegments = segments
      .filter((s) => s.kept)
      .map((s) => ({ start: s.start, end: s.end }));

    if (keptSegments.length === 0) return;

    const blob = await trim(file, keptSegments);
    if (!blob) return;

    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `quickcut_${file.name}`;
    a.click();
    URL.revokeObjectURL(url);
  }, [file, loaded, load, trim, duration, cuts, removedSegments]);

  const segments = getSegments(duration, cuts, removedSegments);
  const keptSegments = segments.filter((s) => s.kept);
  const outputDuration = keptSegments.reduce(
    (acc, s) => acc + (s.end - s.start),
    0
  );

  return (
    <div className="h-full flex flex-col bg-background">
      <TopBar
        onExport={handleExport}
        exporting={exporting || loading}
        progress={loading ? 0 : progress}
        hasVideo={!!file}
      />

      <div className="flex flex-1 min-h-0">
        {/* Main content */}
        <div className="flex-1 flex flex-col p-3 gap-3 min-w-0">
          {videoUrl ? (
            <VideoPreview
              videoUrl={videoUrl}
              currentTime={currentTime}
              onTimeUpdate={setCurrentTime}
              onDurationChange={handleDurationChange}
              onVideoRef={handleVideoRef}
            />
          ) : (
            <DropZone onFileSelect={handleFileSelect} />
          )}
        </div>

        {/* Right sidebar */}
        <ClipProperties
          file={file}
          duration={duration}
          videoWidth={videoWidth}
          videoHeight={videoHeight}
          cutCount={cuts.length}
          keptSegmentCount={keptSegments.length}
          outputDuration={outputDuration}
        />
      </div>

      {/* Bottom timeline */}
      <Timeline
        duration={duration}
        currentTime={currentTime}
        cuts={cuts}
        removedSegments={removedSegments}
        onCutsChange={setCuts}
        onRemovedSegmentsChange={setRemovedSegments}
        onSeek={handleSeek}
      />

      {/* Loading overlay */}
      {loading && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
          <div className="bg-surface rounded-xl p-6 text-center shadow-2xl">
            <div className="w-8 h-8 border-2 border-accent border-t-transparent rounded-full animate-spin mx-auto mb-3" />
            <p className="text-sm font-medium">Loading FFmpeg engine...</p>
            <p className="text-xs text-muted mt-1">This only happens once</p>
          </div>
        </div>
      )}
    </div>
  );
}
