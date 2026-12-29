import fs from "node:fs";
import path from "node:path";

const root = process.cwd();

const targets = [
  {
    src: path.join(root, "node_modules", "@ffmpeg", "ffmpeg", "dist", "esm"),
    dest: path.join(root, "public", "ffmpeg", "worker"),
    files: ["worker.js", "const.js", "errors.js"],
  },
  {
    src: path.join(root, "node_modules", "@ffmpeg", "core", "dist", "esm"),
    dest: path.join(root, "public", "ffmpeg", "core"),
    files: ["ffmpeg-core.js", "ffmpeg-core.wasm"],
  },
  {
    src: path.join(root, "node_modules", "@ffmpeg", "core-mt", "dist", "esm"),
    dest: path.join(root, "public", "ffmpeg", "core-mt"),
    files: ["ffmpeg-core.js", "ffmpeg-core.wasm", "ffmpeg-core.worker.js"],
  },
];

for (const { src, dest, files } of targets) {
  if (!fs.existsSync(src)) {
    throw new Error(`Missing FFmpeg directory: ${src}`);
  }
  fs.mkdirSync(dest, { recursive: true });
  for (const file of files) {
    const from = path.join(src, file);
    const to = path.join(dest, file);
    if (!fs.existsSync(from)) {
      throw new Error(`Missing FFmpeg asset: ${from}`);
    }
    fs.copyFileSync(from, to);
  }
}

console.log("Synced self-hosted FFmpeg worker & WASM assets to public/ffmpeg/");
