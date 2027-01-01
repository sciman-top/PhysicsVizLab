#!/usr/bin/env node
/**
 * Deterministic Playwright + FFmpeg image2pipe video renderer (V2)
 * Features:
 * - Per-shot SHA-256 hash caching with atomic .tmp.mp4 -> .mp4 writes
 * - Multi-page parallel worker rendering
 * - Supports silent visual cards (e.g. cover intro) via anullsrc
 * - Broadcast EBU R128 loudness normalization (-16 LUFS) on final mux
 * - Balanced CRF 21 default (~25-30 MB for 3-min 1080p) for smooth WeChat/PPT distribution
 */

import { chromium } from "@playwright/test";
import { spawn, execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

function parseArgs(argv) {
  const args = {
    timeline: "",
    out: "",
    width: 1920,
    height: 1080,
    onlyShots: null,
    force: false,
    crf: 18,
    preset: "medium",
    concurrency: 4,
    frameFormat: "jpeg",
    jpegQuality: 96,
    loudnorm: true,
  };
  const requireValue = (flag, idx) => {
    const val = argv[idx];
    if (val === undefined || val.startsWith("--")) {
      console.error(`Missing value for ${flag}`);
      process.exit(2);
    }
    return val;
  };
  for (let i = 2; i < argv.length; i++) {
    const k = argv[i];
    if (k === "--timeline") args.timeline = requireValue(k, ++i);
    else if (k === "--out") args.out = requireValue(k, ++i);
    else if (k === "--width") args.width = Number(requireValue(k, ++i));
    else if (k === "--height") args.height = Number(requireValue(k, ++i));
    else if (k === "--only-shots") args.onlyShots = new Set(requireValue(k, ++i).split(",").map((s) => s.trim()).filter(Boolean));
    else if (k === "--crf") args.crf = Number(requireValue(k, ++i));
    else if (k === "--preset") args.preset = requireValue(k, ++i);
    else if (k === "--concurrency") args.concurrency = Math.max(1, Number(requireValue(k, ++i)));
    else if (k === "--frame-format") args.frameFormat = requireValue(k, ++i);
    else if (k === "--no-loudnorm") args.loudnorm = false;
    else if (k === "--force") args.force = true;
  }
  if (!args.timeline || !args.out) {
    console.error("Usage: node tools/video/render-video.mjs --timeline <timeline.json> --out <out.mp4> [--width 1920 --height 1080 --crf 21 --concurrency 4 --only-shots s01,s02 --force]");
    process.exit(2);
  }
  return args;
}

function renderShotViaPipe(page, shotIndex, shot, fps, outMp4, keyframePng, opts) {
  return new Promise((resolve, reject) => {
    fs.mkdirSync(path.dirname(outMp4), { recursive: true });
    fs.mkdirSync(path.dirname(keyframePng), { recursive: true });
    const tmpMp4 = `${outMp4}.tmp.mp4`;

    const padMs = Math.round((shot.padStartSec || 0) * 1000);
    const totalSec = (shot.durationFrames / fps).toFixed(4);
    const isJpeg = opts.frameFormat === "jpeg";

    const ffArgs = [
      "-y",
      "-f", "image2pipe",
      "-vcodec", isJpeg ? "mjpeg" : "png",
      "-framerate", String(fps),
      "-i", "pipe:0",
    ];

    if (shot.audioFile) {
      ffArgs.push(
        "-i", shot.audioFile,
        "-filter_complex", `[1:a]adelay=${padMs}|${padMs},apad,atrim=0:${totalSec}[aout]`,
        "-map", "0:v:0",
        "-map", "[aout]"
      );
    } else {
      ffArgs.push(
        "-f", "lavfi",
        "-i", "anullsrc=channel_layout=stereo:sample_rate=48000",
        "-t", totalSec,
        "-map", "0:v:0",
        "-map", "1:a:0"
      );
    }

    // Real color conversion pipeline:
    // - PNG frames arrive as sRGB -> convert to BT.709 limited range (tv) YUV420p
    // - MJPEG frames arrive as full-range BT.601 -> convert explicitly to BT.709 tv YUV420p
    const vfColor = isJpeg
      ? "scale=in_color_matrix=bt601:in_range=full:out_color_matrix=bt709:out_range=tv,format=yuv420p"
      : "scale=out_color_matrix=bt709:out_range=tv,format=yuv420p";

    ffArgs.push(
      "-vf", vfColor,
      "-c:v", "libx264",
      "-profile:v", "high",
      "-level", "4.1",
      "-preset", opts.preset,
      "-crf", String(opts.crf),
      "-pix_fmt", "yuv420p",
      "-colorspace", "bt709",
      "-color_primaries", "bt709",
      "-color_trc", "bt709",
      "-color_range", "tv",
      "-r", String(fps),
      "-c:a", "aac",
      "-b:a", "192k",
      "-ar", "48000",
      "-ac", "2",
      "-movflags", "+faststart",
      tmpMp4
    );

    const ff = spawn("ffmpeg", ffArgs, { stdio: ["pipe", "ignore", "pipe"] });
    let stderrBuf = "";
    let ffClosed = false;
    ff.stderr.on("data", (d) => { stderrBuf += d.toString(); });
    ff.stdin.on("error", (err) => {
      if (err && (err.code === "EPIPE" || err.code === "ERR_STREAM_DESTROYED")) return;
      reject(err);
    });
    ff.on("error", (err) => {
      ffClosed = true;
      reject(err);
    });
    ff.on("close", (code) => {
      ffClosed = true;
      if (code === 0) {
        try {
          fs.renameSync(tmpMp4, outMp4);
          resolve();
        } catch (err) {
          try { fs.rmSync(tmpMp4, { force: true }); } catch { /* cleanup is best-effort */ }
          reject(err);
        }
      } else {
        try { fs.rmSync(tmpMp4, { force: true }); } catch { /* cleanup is best-effort */ }
        reject(new Error(`ffmpeg exited ${code} on ${shot.id}:\n${stderrBuf.slice(-800)}`));
      }
    });

    const waitForDrainOrExit = () =>
      new Promise((res, rej) => {
        if (ffClosed || ff.stdin.destroyed) {
          rej(new Error(`ffmpeg closed stdin early on ${shot.id}:\n${stderrBuf.slice(-800)}`));
          return;
        }
        const cleanup = () => {
          ff.stdin.off("drain", onDrain);
          ff.stdin.off("error", onErr);
          ff.off("close", onClose);
          ff.off("error", onErr);
        };
        const onDrain = () => { cleanup(); res(); };
        const onErr = (err) => { cleanup(); rej(err); };
        const onClose = (code) => {
          cleanup();
          rej(new Error(`ffmpeg exited (${code}) while draining ${shot.id}:\n${stderrBuf.slice(-800)}`));
        };
        ff.stdin.once("drain", onDrain);
        ff.stdin.once("error", onErr);
        ff.once("close", onClose);
        ff.once("error", onErr);
      });

    (async () => {
      const keyFrameIdx = Math.min(shot.durationFrames - 1, Math.max(0, Math.floor(shot.durationFrames * 0.62)));
      try {
        for (let f = 0; f < shot.durationFrames; f++) {
          if (ffClosed || ff.stdin.destroyed) break;
          await page.evaluate(({ idx, frame }) => window.setShotFrame(idx, frame), { idx: shotIndex, frame: f });
          if (ffClosed || ff.stdin.destroyed) break;
          if (f === keyFrameIdx) {
            const kfBuf = await page.screenshot({ type: "png" });
            fs.writeFileSync(keyframePng, kfBuf);
          }
          const buf = isJpeg
            ? await page.screenshot({ type: "jpeg", quality: opts.jpegQuality })
            : await page.screenshot({ type: "png" });
          if (ffClosed || ff.stdin.destroyed) break;
          if (!ff.stdin.write(buf)) {
            await waitForDrainOrExit();
          }
        }
        if (!ffClosed && !ff.stdin.destroyed) {
          ff.stdin.end();
        }
      } catch (err) {
        ff.kill("SIGKILL");
        reject(err);
      }
    })();
  });
}

async function main() {
  const args = parseArgs(process.argv);
  const tlPath = path.resolve(args.timeline);
  const timeline = JSON.parse(fs.readFileSync(tlPath, "utf-8"));
  // Resolve local stateEvent imagePatch assetPath -> file:// URL for Playwright browser
  for (const s of timeline.shots) {
    for (const ev of s.stateEvents || []) {
      if (ev.type === "imagePatch" && ev.assetPath) {
        ev.assetUrl = pathToFileURL(path.resolve(ev.assetPath)).href;
      }
    }
  }
  const cacheDir = path.dirname(tlPath);
  const shotsCacheDir = path.join(cacheDir, `shots_${args.width}x${args.height}_crf${args.crf}`);
  const keyframesDir = path.join(cacheDir, `keyframes_${args.width}x${args.height}_v2`);
  fs.mkdirSync(shotsCacheDir, { recursive: true });
  fs.mkdirSync(keyframesDir, { recursive: true });

  const selectedIndices = timeline.shots
    .map((s, idx) => ({ s, idx }))
    .filter(({ s }) => !args.onlyShots || args.onlyShots.has(s.id));

  if (selectedIndices.length === 0) {
    throw new Error("No matching shots selected.");
  }

  const fps = timeline.fps || 30;
  const toRender = [];
  const concatList = [];

  for (const { s, idx } of selectedIndices) {
    const segPath = path.join(shotsCacheDir, `${s.id}_${s.shotHash}.mp4`);
    const kfPath = path.join(keyframesDir, `${s.id}.png`);
    concatList.push(segPath);
    if (!args.force && fs.existsSync(segPath) && fs.statSync(segPath).size > 1024) {
      console.log(`[CACHE HIT] ${s.id} (${s.durationFrames}f) -> ${path.basename(segPath)}`);
    } else {
      toRender.push({ s, idx, segPath, kfPath });
    }
  }

  const totalT0 = Date.now();
  if (toRender.length > 0) {
    const playerHtml = path.resolve("tools/video/player.html");
    const playerUrl = `${pathToFileURL(playerHtml).href}?render=1`;
    const imgUrl = pathToFileURL(path.resolve(timeline.imagePath)).href;

    const browser = await chromium.launch({
      headless: true,
      args: ["--disable-gpu-sandbox", "--enable-unsafe-swiftshader"],
    });
    try {
      const workerCount = Math.min(args.concurrency, toRender.length);
      let cursor = 0;

      const runWorker = async (workerId) => {
        const page = await browser.newPage({
          viewport: { width: args.width, height: args.height },
          deviceScaleFactor: 1,
        });
        await page.goto(playerUrl, { waitUntil: "load" });
        await page.evaluate(
          async ({ tl, src }) => {
            await window.initStage(tl, src);
          },
          { tl: timeline, src: imgUrl }
        );
        await page.waitForFunction(() => window.__videoReady === true);

        while (true) {
          const myIdx = cursor++;
          if (myIdx >= toRender.length) break;
          const item = toRender[myIdx];
          const t0 = Date.now();
          console.log(`[W${workerId} RENDER] ${item.s.id} (${item.s.durationFrames}f, ${item.s.durationSec}s) @ ${args.width}x${args.height}...`);
          await renderShotViaPipe(page, item.idx, item.s, fps, item.segPath, item.kfPath, args);
          const dt = ((Date.now() - t0) / 1000).toFixed(1);
          const rfps = (item.s.durationFrames / Math.max(0.1, (Date.now() - t0) / 1000)).toFixed(1);
          console.log(`[W${workerId} DONE]   ${item.s.id} in ${dt}s (${rfps} fps)`);
        }
        await page.close();
      };

      await Promise.all(Array.from({ length: workerCount }, (_, i) => runWorker(i + 1)));
    } finally {
      await browser.close();
    }
  }

  const outMp4 = path.resolve(args.out);
  const tmpOutMp4 = `${outMp4}.tmp.mp4`;
  fs.mkdirSync(path.dirname(outMp4), { recursive: true });
  const listFile = path.join(cacheDir, `concat_${args.width}x${args.height}_crf${args.crf}.txt`);
  const escapeConcatPath = (p) => p.replace(/\\/g, "/").replace(/'/g, "'\\''");
  const listBody = concatList.map((p) => `file '${escapeConcatPath(p)}'`).join("\n") + "\n";
  fs.writeFileSync(listFile, listBody, "utf-8");

  const concatArgs = ["-y", "-f", "concat", "-safe", "0", "-i", listFile, "-c:v", "copy"];
  if (args.loudnorm) {
    concatArgs.push("-af", "loudnorm=I=-16:TP=-1.5:LRA=11");
  }
  concatArgs.push("-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-movflags", "+faststart", tmpOutMp4);

  try {
    execFileSync("ffmpeg", concatArgs, { stdio: "inherit" });
    fs.renameSync(tmpOutMp4, outMp4);
  } catch (err) {
    try { fs.rmSync(tmpOutMp4, { force: true }); } catch { /* cleanup is best-effort */ }
    throw err;
  }

  const probe = execFileSync(
    "ffprobe",
    [
      "-v", "error",
      "-show_entries", "format=duration,size:stream=codec_type,width,height,r_frame_rate,color_space,color_primaries,color_transfer,color_range",
      "-of", "json",
      outMp4,
    ],
    { encoding: "utf-8" }
  );
  const info = JSON.parse(probe);
  const vStream = info.streams.find((s) => s.codec_type === "video");
  const dur = Number(info.format.duration).toFixed(2);
  const mb = (Number(info.format.size) / (1024 * 1024)).toFixed(2);
  const totalSec = ((Date.now() - totalT0) / 1000).toFixed(1);
  console.log(`\n[VIDEO READY] ${outMp4}`);
  console.log(`  Resolution: ${vStream.width}x${vStream.height} @ ${vStream.r_frame_rate} | Color: ${vStream.color_space}/${vStream.color_primaries}/${vStream.color_transfer} (${vStream.color_range}) | Duration: ${dur}s | Size: ${mb} MB | Elapsed: ${totalSec}s`);
  console.log(`  Rendered: ${toRender.length} | Cache hits: ${selectedIndices.length - toRender.length}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
