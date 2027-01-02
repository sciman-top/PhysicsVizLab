#!/usr/bin/env node
/**
 * Deterministic Interactive Lesson Video Renderer (V2 — Multi-segment tracks + Minimal Pure Stage)
 * Drives standalone PhysicsVizLab HTML lessons via SceneDirector + Playwright -> FFmpeg image2pipe.
 */

import { chromium } from "@playwright/test";
import { spawn, execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));

function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function renameWithRetry(src, dst, maxAttempts = 8) {
  let lastErr = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      fs.renameSync(src, dst);
      return;
    } catch (err) {
      lastErr = err;
      if (err && (err.code === "EPERM" || err.code === "EBUSY" || err.code === "EACCES")) {
        sleepSync(80 * attempt);
        continue;
      }
      throw err;
    }
  }
  // Fallback: copy over target then remove temp file (handles Windows Explorer handle locks)
  try {
    fs.copyFileSync(src, dst);
    fs.rmSync(src, { force: true });
    return;
  } catch {
    throw lastErr;
  }
}

function appendStageOnlyQuery(urlQuery, enableStageOnly) {
  const params = new URLSearchParams(urlQuery || "");
  if (enableStageOnly && !params.has("stageOnly")) params.set("stageOnly", "1");
  if (!params.has("videoRender")) params.set("videoRender", "1");
  return params.toString();
}

function runAudioVideoQa(outMp4) {
  const checkScript = path.join(SCRIPT_DIR, "check-audio.py");
  if (!fs.existsSync(checkScript)) return;
  const pyBin = resolvePythonBin();
  try {
    execFileSync(pyBin, [checkScript, outMp4], { stdio: "inherit" });
  } catch (err) {
    console.warn(`[WARN] check-audio.py reported issues or could not run: ${err?.message || err}`);
  }
}

function resolvePythonBin() {
  const venvPyWin = path.join(SCRIPT_DIR, ".venv", "Scripts", "python.exe");
  const venvPyPosix = path.join(SCRIPT_DIR, ".venv", "bin", "python");
  return fs.existsSync(venvPyWin) ? venvPyWin : (fs.existsSync(venvPyPosix) ? venvPyPosix : "python");
}

function probeWorkingEncoder(requested) {
  if (requested !== "auto") return requested;
  for (const candidate of ["h264_nvenc", "h264_qsv"]) {
    try {
      execFileSync(
        "ffmpeg",
        [
          "-v", "error",
          "-f", "lavfi",
          "-i", "color=c=black:s=256x256:d=0.1",
          "-frames:v", "1",
          "-vf", "format=yuv420p",
          "-c:v", candidate,
          "-f", "null", "-",
        ],
        { stdio: "ignore", timeout: 4000 }
      );
      console.log(`[ENCODER] Auto-selected hardware encoder: ${candidate}`);
      return candidate;
    } catch {
      // Candidate unavailable on current hardware/driver
    }
  }
  console.log("[ENCODER] Auto-selected software encoder: libx264");
  return "libx264";
}

function escapeFfmpegFilterPath(filePath) {
  return filePath
    .replace(/\\/g, "/")
    .replace(/:/g, "\\:")
    .replace(/'/g, "\\'");
}

function fmtAssTime(sec) {
  const cs = Math.round(Math.max(0, sec) * 100);
  const h = Math.floor(cs / 360000);
  const m = Math.floor((cs % 360000) / 6000);
  const s = Math.floor((cs % 6000) / 100);
  const remCs = cs % 100;
  return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}.${String(remCs).padStart(2, "0")}`;
}

function writeSubsetAssFile(outAssPath, timeline, selectedIndices, fps) {
  const w = Math.round(timeline.canvas?.width || 1920);
  const h = Math.round(timeline.canvas?.height || 1080);
  const lines = [
    "[Script Info]",
    `Title: ${timeline.title || timeline.slug || "PhysicsVizLab"}`,
    "ScriptType: v4.00+",
    `PlayResX: ${w}`,
    `PlayResY: ${h}`,
    "ScaledBorderAndShadow: yes",
    "WrapStyle: 2",
    "",
    "[V4+ Styles]",
    "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
    "Style: Default,Microsoft YaHei,42,&H00FFFFFF,&H0047E0FD,&H38180D09,&H38180D09,1,0,0,0,100,100,1,0,3,14,0,2,110,110,32,1",
    "",
    "[Events]",
    "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
  ];
  let cursorSec = 0;
  for (const { s } of selectedIndices) {
    for (const sub of s.subtitles || []) {
      const escaped = String(sub.text || "")
        .replace(/\\/g, "\\\\")
        .replace(/\{/g, "\\{")
        .replace(/\}/g, "\\}")
        .replace(/==([^=]+)==/g, "{\\c&H0047E0FD&\\b1}$1{\\r}");
      lines.push(
        `Dialogue: 0,${fmtAssTime(cursorSec + sub.startSec)},${fmtAssTime(cursorSec + sub.endSec)},Default,,0,0,0,,${escaped}`
      );
    }
    cursorSec += (s.durationFrames || 0) / fps;
  }
  fs.writeFileSync(outAssPath, `\uFEFF${lines.join("\n")}\n`, "utf-8");
  return outAssPath;
}

function parseArgs(argv) {
  const args = {
    timeline: "",
    out: "",
    width: 1920,
    height: 1080,
    onlyShots: null,
    force: false,
    crf: 18,
    preset: "slow",
    encoder: "libx264",
    frameFormat: "jpeg",
    jpegQuality: 98,
    supersample: 1.5,
    loudnorm: true,
    softwareGl: false,
    snapshotsOnly: false,
    grid: false,
    concurrency: 1,
    settleFrames: 36,
    runQa: true,
    subtitleMode: "",
    staticReuse: true,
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
    else if (k === "--encoder") args.encoder = requireValue(k, ++i);
    else if (k === "--frame-format") args.frameFormat = requireValue(k, ++i);
    else if (k === "--supersample") args.supersample = Math.max(1, Math.min(2, Number(requireValue(k, ++i)) || 1.5));
    else if (k === "--subtitle-mode") args.subtitleMode = requireValue(k, ++i);
    else if (k === "--no-static-reuse") args.staticReuse = false;
    else if (k === "--no-loudnorm") args.loudnorm = false;
    else if (k === "--no-qa") args.runQa = false;
    else if (k === "--software-gl") args.softwareGl = true;
    else if (k === "--snapshots-only") args.snapshotsOnly = true;
    else if (k === "--grid") args.grid = true;
    else if (k === "--concurrency") args.concurrency = Math.max(1, Math.min(8, Number(requireValue(k, ++i)) || 1));
    else if (k === "--settle-frames") args.settleFrames = Math.max(3, Math.min(120, Number(requireValue(k, ++i)) || 36));
    else if (k === "--force") args.force = true;
  }
  if (!args.timeline || !args.out) {
    console.error("Usage: node tools/video/render-lesson-video.mjs --timeline <timeline.json> --out <out.mp4>");
    process.exit(2);
  }
  const VALID_SUB_MODES = new Set(["", "dom", "ass", "none"]);
  if (!VALID_SUB_MODES.has(args.subtitleMode)) {
    console.error(`Invalid --subtitle-mode "${args.subtitleMode}". Expected one of: dom, ass, none`);
    process.exit(2);
  }
  const VALID_ENCODERS = new Set(["auto", "libx264", "h264_nvenc", "h264_qsv"]);
  if (!VALID_ENCODERS.has(args.encoder)) {
    console.error(`Invalid --encoder "${args.encoder}". Expected one of: auto, libx264, h264_nvenc, h264_qsv`);
    process.exit(2);
  }
  return args;
}

function easeInOutCubic(t) {
  const x = Math.max(0, Math.min(1, t));
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

export function applyEasing(t, mode = "easeInOut") {
  const x = Math.max(0, Math.min(1, t));
  if (mode === "linear") return x;
  if (mode === "hold") return 0;
  if (mode === "easeIn") return x * x * x;
  if (mode === "easeOut") return 1 - Math.pow(1 - x, 3);
  return easeInOutCubic(x);
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function lerpVec3(a, b, t) {
  return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
}

function catmullRom1D(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return 0.5 * (
    (2 * p1)
    + (-p0 + p2) * t
    + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2
    + (-p0 + 3 * p1 - 3 * p2 + p3) * t3
  );
}

function catmullRomVec3(p0, p1, p2, p3, t) {
  return [
    catmullRom1D(p0[0], p1[0], p2[0], p3[0], t),
    catmullRom1D(p0[1], p1[1], p2[1], p3[1], t),
    catmullRom1D(p0[2], p1[2], p2[2], p3[2], t),
  ];
}

function shortestAngleDelta(fromRad, toRad) {
  const twoPi = Math.PI * 2;
  return (((toRad - fromRad + Math.PI) % twoPi) + twoPi) % twoPi - Math.PI;
}

function vecToSpherical(pos, target) {
  const dx = pos[0] - target[0];
  const dy = pos[1] - target[1];
  const dz = pos[2] - target[2];
  const r = Math.max(1e-4, Math.hypot(dx, dy, dz));
  const theta = Math.atan2(dx, dz);
  const phi = Math.acos(Math.max(-1, Math.min(1, dy / r)));
  return { r, theta, phi };
}

function sphericalToVec(target, r, theta, phi) {
  const sinPhi = Math.sin(phi);
  return [
    Number((target[0] + r * sinPhi * Math.sin(theta)).toFixed(4)),
    Number((target[1] + r * Math.cos(phi)).toFixed(4)),
    Number((target[2] + r * sinPhi * Math.cos(theta)).toFixed(4)),
  ];
}

export function evalCameraTrack(cameraTrack, ratio, interpolation = "linear") {
  if (!Array.isArray(cameraTrack) || cameraTrack.length === 0) return null;
  if (ratio <= cameraTrack[0].at) {
    return { pos: [...cameraTrack[0].pos], target: [...cameraTrack[0].target] };
  }
  const last = cameraTrack[cameraTrack.length - 1];
  if (ratio >= last.at) {
    return { pos: [...last.pos], target: [...last.target] };
  }

  let segStart = 0;
  for (let i = 0; i < cameraTrack.length; i++) {
    if (cameraTrack[i].at <= ratio) segStart = i;
    else break;
  }
  const k0 = cameraTrack[segStart];
  const k1 = cameraTrack[segStart + 1];
  if (!k1 || ratio <= k0.at || k0.easing === "hold") {
    return { pos: [...k0.pos], target: [...k0.target] };
  }
  const span = Math.max(1e-6, k1.at - k0.at);
  const rawT = Math.max(0, Math.min(1, (ratio - k0.at) / span));
  const segEasing = k0.easing || (interpolation === "spline" ? "smooth" : "easeInOut");
  const localT = segEasing === "smooth" ? rawT : applyEasing(rawT, segEasing);

  if (interpolation === "orbit") {
    const tgt = lerpVec3(k0.target, k1.target, localT);
    const s0 = vecToSpherical(k0.pos, k0.target);
    const s1 = vecToSpherical(k1.pos, k1.target);
    const r = lerp(s0.r, s1.r, localT);
    const theta = s0.theta + shortestAngleDelta(s0.theta, s1.theta) * localT;
    const phi = lerp(s0.phi, s1.phi, localT);
    return { pos: sphericalToVec(tgt, r, theta, phi), target: tgt };
  }

  if (interpolation === "spline" || segEasing === "smooth") {
    const km1 = cameraTrack[Math.max(0, segStart - 1)];
    const kp2 = cameraTrack[Math.min(cameraTrack.length - 1, segStart + 2)];
    return {
      pos: catmullRomVec3(km1.pos, k0.pos, k1.pos, kp2.pos, rawT),
      target: catmullRomVec3(km1.target, k0.target, k1.target, kp2.target, rawT),
    };
  }

  return {
    pos: lerpVec3(k0.pos, k1.pos, localT),
    target: lerpVec3(k0.target, k1.target, localT),
  };
}

/**
 * Evaluate a piecewise keyframe track with optional per-segment easing:
 * keyframes: [{ at: 0.0, value: 30, easing: "linear" }, { at: 0.3, value: 20, easing: "hold" }, ...]
 * For duplicate timestamps (k0.at === k1.at), the later-declared keyframe takes precedence.
 */
export function evalTrack(keyframes, ratio, opts = {}) {
  if (!Array.isArray(keyframes) || keyframes.length === 0) return undefined;
  const wrapVal = (v) => (opts.wrap && typeof v === "number" ? Number(((((v % 1) + 1) % 1)).toFixed(4)) : v);
  if (ratio < keyframes[0].at) return wrapVal(keyframes[0].value);
  const last = keyframes[keyframes.length - 1];
  if (ratio >= last.at) return wrapVal(last.value);

  // Pick the last keyframe whose timestamp is <= ratio (handles zero-width jumps deterministically)
  let segStart = 0;
  for (let i = 0; i < keyframes.length; i++) {
    if (keyframes[i].at <= ratio) segStart = i;
    else break;
  }
  const k0 = keyframes[segStart];
  const k1 = keyframes[segStart + 1];
  if (!k1 || ratio <= k0.at) return wrapVal(k0.value);
  if (k0.easing === "hold") return wrapVal(k0.value);
  const span = Math.max(1e-6, k1.at - k0.at);
  const rawT = Math.max(0, Math.min(1, (ratio - k0.at) / span));
  if (k0.easing === "smooth" && typeof k0.value === "number" && typeof k1.value === "number") {
    const km1 = keyframes[Math.max(0, segStart - 1)];
    const kp2 = keyframes[Math.min(keyframes.length - 1, segStart + 2)];
    const v = catmullRom1D(
      typeof km1.value === "number" ? km1.value : k0.value,
      k0.value,
      k1.value,
      typeof kp2.value === "number" ? kp2.value : k1.value,
      rawT
    );
    return wrapVal(Number(v.toFixed(4)));
  }
  const localT = applyEasing(rawT, k0.easing || "easeInOut");
  if (typeof k0.value === "number" && typeof k1.value === "number") {
    return wrapVal(Number(lerp(k0.value, k1.value, localT).toFixed(4)));
  }
  if (Array.isArray(k0.value) && Array.isArray(k1.value)) {
    return lerpVec3(k0.value, k1.value, localT);
  }
  return localT >= 0.5 ? k1.value : k0.value;
}

function evalOverlayAlpha(ratio, startRatio = 0, endRatio = 1, fadeSpan = 0.025) {
  if (ratio < startRatio || ratio > endRatio) return 0;
  const fin = startRatio <= 0.001 ? 1 : Math.min(1, (ratio - startRatio) / Math.max(0.005, fadeSpan));
  const fout = endRatio >= 0.999 ? 1 : Math.min(1, (endRatio - ratio) / Math.max(0.005, fadeSpan));
  return Number(Math.max(0, Math.min(fin, fout)).toFixed(3));
}

function computeShotFrameState(shot, frameIdx, fps, firedOnceSet, forceApplyBase = false) {
  const totalFrames = Math.max(1, shot.durationFrames);
  const ratio = totalFrames > 1 ? frameIdx / (totalFrames - 1) : 1;
  const sec = frameIdx / fps;
  const ls = shot.lessonState || {};

  // Base static state (only send on frame 0 when skipBaseAfterFrame0 is set, e.g. during ray animation)
  const patch = {};
  if (ls.start) {
    if (!ls.skipBaseAfterFrame0 || frameIdx === 0 || forceApplyBase) {
      Object.assign(patch, ls.start);
    }
  }

  // Piecewise tracks for numeric / boolean / string params
  const wrapSet = new Set(Array.isArray(ls.wrapTracks) ? ls.wrapTracks : []);
  if (ls.tracks) {
    for (const [key, kfs] of Object.entries(ls.tracks)) {
      const val = evalTrack(kfs, ratio, { wrap: wrapSet.has(key) });
      if (val !== undefined) {
        patch[key] = val;
      }
    }
  }

  // Discrete sticky events (applied on every frame once ratio >= atRatio)
  for (const ev of ls.events || []) {
    if (ratio >= (ev.atRatio ?? 0) && ev.patch) {
      Object.assign(patch, ev.patch);
    }
  }

  // One-shot events (e.g. playRayAnim: true fired exactly once when crossing atRatio)
  for (let i = 0; i < (ls.onceEvents || []).length; i++) {
    const ev = ls.onceEvents[i];
    if (!firedOnceSet.has(i) && ratio >= (ev.atRatio ?? 0) && ev.patch) {
      firedOnceSet.add(i);
      Object.assign(patch, ev.patch);
    }
  }

  // Auto-track conjugate screen position v = u*f / (u - f)
  if (ls.autoTrackScreen && typeof patch.focalLengthCm === "number" && typeof patch.objectDistanceCm === "number") {
    const f = patch.focalLengthCm;
    const u = patch.objectDistanceCm;
    if (u > f + 0.5) {
      const v = (u * f) / (u - f);
      patch.screenDistanceCm = Number(Math.max(5, Math.min(50, v)).toFixed(3));
    }
  }

  let camera = null;
  if (ls.cameraTrack && Array.isArray(ls.cameraTrack) && ls.cameraTrack.length > 0) {
    camera = evalCameraTrack(ls.cameraTrack, ratio, ls.cameraInterpolation || "linear");
  } else if (ls.cameraStart) {
    const camEnd = ls.cameraEnd || ls.cameraStart;
    const cT = easeInOutCubic(ratio);
    camera = {
      pos: lerpVec3(ls.cameraStart.pos, camEnd.pos, cT),
      target: lerpVec3(ls.cameraStart.target, camEnd.target, cT),
    };
  }

  // Active director overlays (spotlights & semantic annotations, deterministic per-frame)
  const pulse = Number((0.5 + 0.5 * Math.sin(sec * Math.PI * 1.6)).toFixed(3));
  const activeSpotlights = [];
  for (const sp of shot.spotlights || []) {
    const alpha = evalOverlayAlpha(ratio, sp.startRatio ?? 0, sp.endRatio ?? 1);
    if (alpha > 0.01) {
      activeSpotlights.push({ ...sp, alpha, pulse });
    }
  }
  const activeAnnotations = [];
  for (const ann of shot.annotations || []) {
    const alpha = evalOverlayAlpha(ratio, ann.startRatio ?? 0, ann.endRatio ?? 1);
    if (alpha > 0.01) {
      activeAnnotations.push({ ...ann, alpha });
    }
  }
  const overlays = { spotlights: activeSpotlights, annotations: activeAnnotations };

  // Active subtitle clause
  let activeSub = "";
  for (const sub of shot.subtitles || []) {
    if (sec >= sub.startSec - 0.03 && sec <= sub.endSec + 0.08) {
      activeSub = sub.text;
      break;
    }
  }

  return { ratio, sec, patch, camera, overlays, activeSub };
}

const HUD_INIT_SCRIPT = ({ minimalHud, legacyConvexLensChrome }) => {
  if (document.getElementById("pvl-video-hud")) return;

  const style = document.createElement("style");
  style.id = "pvl-video-clean-stage-css";
  style.textContent = `
    html, body, #root {
      margin: 0 !important;
      padding: 0 !important;
      width: 100vw !important;
      height: 100vh !important;
      overflow: hidden !important;
      background: #0b1120 !important;
    }
    *, *::before, *::after {
      transition: none !important;
      animation: none !important;
    }
    /* Unified cross-scene clean stage chrome contract (never touch #pvl-video-hud or [data-video-pip="keep"]) */
    [data-video-chrome="hide"]:not(#pvl-video-hud):not(#pvl-video-hud *),
    .standalone-bar:not(#pvl-video-hud):not(#pvl-video-hud *),
    header:not(#pvl-video-hud *),
    nav:not(#pvl-video-hud *),
    footer:not(#pvl-video-hud *),
    [class*="topbar"]:not(#pvl-video-hud):not(#pvl-video-hud *),
    [class*="control-bar"]:not(#pvl-video-hud):not(#pvl-video-hud *),
    [class*="ControlBar"]:not(#pvl-video-hud):not(#pvl-video-hud *),
    [class*="quick-actions"]:not(#pvl-video-hud):not(#pvl-video-hud *),
    [class*="QuickActions"]:not(#pvl-video-hud):not(#pvl-video-hud *),
    [class*="occluder-pill"]:not(#pvl-video-hud):not(#pvl-video-hud *),
    [class*="occluder-panel"]:not(#pvl-video-hud):not(#pvl-video-hud *),
    [class*="OccluderPanel"]:not(#pvl-video-hud):not(#pvl-video-hud *),
    [class*="dropup"]:not(#pvl-video-hud):not(#pvl-video-hud *),
    [class*="floating-toolbar"]:not(#pvl-video-hud):not(#pvl-video-hud *),
    [class*="hint"]:not(#pvl-video-hud):not(#pvl-video-hud *),
    [class*="Hint"]:not(#pvl-video-hud):not(#pvl-video-hud *),
    ${minimalHud ? '[data-video-pip="keep"]:not(#pvl-video-hud):not(#pvl-video-hud *), [class*="regime-badge"]:not(#pvl-video-hud):not(#pvl-video-hud *), [class*="RegimeStatus"]:not(#pvl-video-hud):not(#pvl-video-hud *),' : ""}
    button:not(#pvl-video-hud button) {
      display: none !important;
      opacity: 0 !important;
      pointer-events: none !important;
    }
    .stage-frame, [class*="stage-frame"], [class*="StageFrame"], main {
      position: fixed !important;
      inset: 0 !important;
      width: 100vw !important;
      height: 100vh !important;
      max-width: none !important;
      max-height: none !important;
      margin: 0 !important;
      padding: 0 !important;
      border-radius: 0 !important;
      border: none !important;
    }
    canvas {
      display: block !important;
    }

    #pvl-video-hud {
      position: fixed;
      inset: 0;
      z-index: 999999;
      pointer-events: none;
      font-family: "Noto Sans SC", "Microsoft YaHei", "PingFang SC", system-ui, sans-serif;
      color: #f8fafc;
      -webkit-font-smoothing: antialiased;
    }
    .pvl-hud-sub-wrap {
      position: absolute;
      left: 110px;
      right: 110px;
      bottom: 30px;
      display: flex;
      justify-content: center;
    }
    .pvl-hud-sub {
      max-width: 1520px;
      padding: 10px 28px;
      border-radius: 12px;
      background: rgba(9, 13, 24, 0.78);
      border: 1px solid rgba(148, 163, 184, 0.18);
      font-size: 32px;
      font-weight: 600;
      line-height: 1.38;
      color: #ffffff;
      text-align: center;
      letter-spacing: 0.02em;
      text-shadow: 0 2px 6px rgba(0, 0, 0, 0.85);
      box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45);
    }
    .pvl-hud-sub .hl {
      color: #fde047;
      font-weight: 700;
    }
  `;
  document.head.appendChild(style);

  // Cleanly hide dynamic floating UI panels (legacy convex-lens text filter scoped strictly to convex-lens)
  const sweepChrome = () => {
    for (const el of document.querySelectorAll("div, span, p, section, aside")) {
      if (el.closest("#pvl-video-hud")) continue;
      if (!minimalHud && el.closest('[data-video-pip="keep"]')) continue;
      if (el.querySelector("canvas")) continue;
      const t = (el.textContent || "").trim();
      if (!t || t.length > 80) continue;
      if (t.includes("左键拖元件") || t.includes("滚轮缩放")) {
        el.style.setProperty("display", "none", "important");
      } else if (legacyConvexLensChrome && (t === "挡板显示" || t.startsWith("挡板显示"))) {
        const box = el.parentElement && !el.parentElement.querySelector("canvas") && (el.parentElement.textContent || "").trim().length <= 80
          ? el.parentElement
          : el;
        box.style.setProperty("display", "none", "important");
      } else if (legacyConvexLensChrome && minimalHud && (t.includes("放大率") || t.includes("照相机") || t.includes("投影仪") || t.includes("1字屏剪影") || t.includes("移动火焰") || t.includes("发光点 y"))) {
        el.style.setProperty("display", "none", "important");
      }
    }
  };
  sweepChrome();
  window.__pvlSweepChrome = sweepChrome;

  const hud = document.createElement("div");
  hud.id = "pvl-video-hud";
  document.body.appendChild(hud);

  const SVG_NS = "http://www.w3.org/2000/svg";
  const directorSvg = document.createElementNS(SVG_NS, "svg");
  directorSvg.id = "pvl-director-svg";
  directorSvg.setAttribute("viewBox", "0 0 1920 1080");
  directorSvg.setAttribute("preserveAspectRatio", "none");
  directorSvg.style.cssText = "position:absolute;inset:0;width:100%;height:100%;pointer-events:none;";
  directorSvg.innerHTML = `
    <defs>
      <filter id="pvl-soft-glow" x="-30%" y="-30%" width="160%" height="160%">
        <feGaussianBlur stdDeviation="4" result="blur"/>
        <feMerge><feMergeNode in="blur"/><feMergeNode in="SourceGraphic"/></feMerge>
      </filter>
      <mask id="pvl-spotlight-mask">
        <rect x="0" y="0" width="1920" height="1080" fill="white"/>
        <g id="pvl-mask-cutouts"></g>
      </mask>
    </defs>
    <rect id="pvl-dim-layer" x="0" y="0" width="1920" height="1080" fill="#020617" opacity="0" mask="url(#pvl-spotlight-mask)"/>
    <g id="pvl-hl-layer"></g>
    <g id="pvl-ann-layer"></g>
  `;
  hud.appendChild(directorSvg);

  const subHost = document.createElement("div");
  subHost.id = "pvl-sub-host";
  hud.appendChild(subHost);

  const maskCutouts = directorSvg.querySelector("#pvl-mask-cutouts");
  const dimLayer = directorSvg.querySelector("#pvl-dim-layer");
  const hlLayer = directorSvg.querySelector("#pvl-hl-layer");
  const annLayer = directorSvg.querySelector("#pvl-ann-layer");

  const drawBrackets = (x1, y1, x2, y2, color, sw, op) => {
    const len = Math.min(34, Math.max(16, Math.min(x2 - x1, y2 - y1) * 0.24));
    const d = [
      `M ${x1} ${y1 + len} L ${x1} ${y1} L ${x1 + len} ${y1}`,
      `M ${x2 - len} ${y1} L ${x2} ${y1} L ${x2} ${y1 + len}`,
      `M ${x1} ${y2 - len} L ${x1} ${y2} L ${x1 + len} ${y2}`,
      `M ${x2 - len} ${y2} L ${x2} ${y2} L ${x2} ${y2 - len}`,
    ].join(" ");
    const p = document.createElementNS(SVG_NS, "path");
    p.setAttribute("d", d);
    p.setAttribute("fill", "none");
    p.setAttribute("stroke", color);
    p.setAttribute("stroke-width", sw);
    p.setAttribute("stroke-linecap", "round");
    p.setAttribute("stroke-linejoin", "round");
    p.setAttribute("opacity", op);
    p.setAttribute("filter", "url(#pvl-soft-glow)");
    return p;
  };

  const escHtml = (txt) =>
    String(txt || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");

  const formatSubtitleHtml = (txt) =>
    escHtml(txt).replace(/==([^=]+)==/g, '<span class="hl">$1</span>');

  window.__pvlUpdateVideoHud = ({ subtitle, overlays }) => {
    if (window.__pvlSweepChrome) window.__pvlSweepChrome();
    maskCutouts.innerHTML = "";
    hlLayer.innerHTML = "";
    annLayer.innerHTML = "";

    const dir = window.__physicsvizlab_director;
    const resolveTarget = (targetId) => {
      if (!targetId || !dir || typeof dir.getAnchor !== "function") return null;
      return dir.getAnchor("", targetId);
    };

    const spots = overlays?.spotlights || [];
    const anns = overlays?.annotations || [];
    let maxDim = 0;

    for (const sp of spots) {
      const a = Number(sp.alpha ?? 1);
      if (a <= 0.01) continue;
      let resolvedCenter = sp.center;
      let resolvedRect = sp.rect;
      if (sp.target) {
        const anc = resolveTarget(sp.target);
        if (!anc) continue;
        if (sp.shape === "circle") {
          resolvedCenter = anc.point;
        } else if (Array.isArray(anc.rect) && anc.rect.length === 4) {
          const pad = Number(sp.padding ?? 0.008);
          resolvedRect = [
            Math.max(0, anc.rect[0] - pad),
            Math.max(0, anc.rect[1] - pad),
            Math.min(1, anc.rect[2] + pad),
            Math.min(1, anc.rect[3] + pad),
          ];
        } else if (Array.isArray(anc.point)) {
          resolvedCenter = anc.point;
        }
      }
      const dim = Number(sp.dimOpacity ?? 0.38) * a;
      if (dim > maxDim) maxDim = dim;
      const col = sp.color || "#fde047";
      const styleMode = sp.style || "outline";
      const pulse = Number(sp.pulse ?? 0.5);
      const strokeOp = (a * (0.78 + pulse * 0.22)).toFixed(3);
      const sw = (3.2 + pulse * 1.3).toFixed(2);

      if ((sp.shape === "circle" || (!resolvedRect && resolvedCenter)) && Array.isArray(resolvedCenter)) {
        const cx = resolvedCenter[0] * 1920;
        const cy = resolvedCenter[1] * 1080;
        const r = Number(sp.radius ?? 0.08) * 1080;
        const cut = document.createElementNS(SVG_NS, "circle");
        cut.setAttribute("cx", cx.toFixed(1));
        cut.setAttribute("cy", cy.toFixed(1));
        cut.setAttribute("r", r.toFixed(1));
        cut.setAttribute("fill", "black");
        maskCutouts.appendChild(cut);
        if (styleMode !== "spotlight") {
          const ring = document.createElementNS(SVG_NS, "circle");
          ring.setAttribute("cx", cx.toFixed(1));
          ring.setAttribute("cy", cy.toFixed(1));
          ring.setAttribute("r", r.toFixed(1));
          ring.setAttribute("fill", "none");
          ring.setAttribute("stroke", col);
          ring.setAttribute("stroke-width", sw);
          ring.setAttribute("opacity", strokeOp);
          ring.setAttribute("filter", "url(#pvl-soft-glow)");
          hlLayer.appendChild(ring);
        }
      } else if (Array.isArray(resolvedRect) && resolvedRect.length === 4) {
        const x1 = resolvedRect[0] * 1920;
        const y1 = resolvedRect[1] * 1080;
        const x2 = resolvedRect[2] * 1920;
        const y2 = resolvedRect[3] * 1080;
        const cut = document.createElementNS(SVG_NS, "rect");
        cut.setAttribute("x", x1.toFixed(1));
        cut.setAttribute("y", y1.toFixed(1));
        cut.setAttribute("width", Math.max(4, x2 - x1).toFixed(1));
        cut.setAttribute("height", Math.max(4, y2 - y1).toFixed(1));
        cut.setAttribute("rx", "14");
        cut.setAttribute("fill", "black");
        maskCutouts.appendChild(cut);
        if (styleMode === "brackets") {
          hlLayer.appendChild(drawBrackets(x1, y1, x2, y2, col, sw, strokeOp));
        } else if (styleMode === "outline") {
          const box = document.createElementNS(SVG_NS, "rect");
          box.setAttribute("x", x1.toFixed(1));
          box.setAttribute("y", y1.toFixed(1));
          box.setAttribute("width", Math.max(4, x2 - x1).toFixed(1));
          box.setAttribute("height", Math.max(4, y2 - y1).toFixed(1));
          box.setAttribute("rx", "14");
          box.setAttribute("fill", "none");
          box.setAttribute("stroke", col);
          box.setAttribute("stroke-width", sw);
          box.setAttribute("opacity", strokeOp);
          box.setAttribute("filter", "url(#pvl-soft-glow)");
          hlLayer.appendChild(box);
        }
      }
    }
    dimLayer.setAttribute("opacity", maxDim.toFixed(3));

    for (const ann of anns) {
      const a = Number(ann.alpha ?? 1);
      if (a <= 0.01) continue;
      let resolvedAnchor = ann.anchor;
      let resolvedLabelPos = ann.labelPos;
      if (ann.target) {
        const anc = resolveTarget(ann.target);
        if (!anc || !Array.isArray(anc.point)) continue;
        const aOff = Array.isArray(ann.anchorOffset) ? ann.anchorOffset : [0, 0];
        resolvedAnchor = [anc.point[0] + aOff[0], anc.point[1] + aOff[1]];
        if (!Array.isArray(resolvedLabelPos)) {
          const lOff = Array.isArray(ann.labelOffset) ? ann.labelOffset : [0, -0.18];
          resolvedLabelPos = [
            Math.max(0.08, Math.min(0.92, resolvedAnchor[0] + lOff[0])),
            Math.max(0.07, Math.min(0.78, resolvedAnchor[1] + lOff[1])),
          ];
        }
      }
      if (!Array.isArray(resolvedAnchor) || !Array.isArray(resolvedLabelPos)) continue;
      const ax = resolvedAnchor[0] * 1920;
      const ay = resolvedAnchor[1] * 1080;
      const lx = resolvedLabelPos[0] * 1920;
      const ly = resolvedLabelPos[1] * 1080;
      const col = ann.color || "#fde047";
      const txt = String(ann.text || "");
      const g = document.createElementNS(SVG_NS, "g");
      g.setAttribute("opacity", a.toFixed(3));

      const line = document.createElementNS(SVG_NS, "line");
      line.setAttribute("x1", ax.toFixed(1));
      line.setAttribute("y1", ay.toFixed(1));
      line.setAttribute("x2", lx.toFixed(1));
      line.setAttribute("y2", ly.toFixed(1));
      line.setAttribute("stroke", col);
      line.setAttribute("stroke-width", "3");
      line.setAttribute("stroke-linecap", "round");
      g.appendChild(line);

      const dot = document.createElementNS(SVG_NS, "circle");
      dot.setAttribute("cx", ax.toFixed(1));
      dot.setAttribute("cy", ay.toFixed(1));
      dot.setAttribute("r", "6");
      dot.setAttribute("fill", col);
      dot.setAttribute("filter", "url(#pvl-soft-glow)");
      g.appendChild(dot);

      const estW = Math.max(110, txt.length * 24 + 34);
      const pillH = 44;
      const px = Math.max(24, Math.min(1920 - estW - 24, lx - estW / 2));
      const py = Math.max(24, Math.min(1080 - pillH - 110, ly - pillH / 2));

      const pill = document.createElementNS(SVG_NS, "rect");
      pill.setAttribute("x", px.toFixed(1));
      pill.setAttribute("y", py.toFixed(1));
      pill.setAttribute("width", estW.toFixed(1));
      pill.setAttribute("height", String(pillH));
      pill.setAttribute("rx", "10");
      pill.setAttribute("fill", "rgba(9, 13, 24, 0.88)");
      pill.setAttribute("stroke", col);
      pill.setAttribute("stroke-width", "2.2");
      g.appendChild(pill);

      const labelEl = document.createElementNS(SVG_NS, "text");
      labelEl.setAttribute("x", (px + estW / 2).toFixed(1));
      labelEl.setAttribute("y", (py + 29).toFixed(1));
      labelEl.setAttribute("text-anchor", "middle");
      labelEl.setAttribute("fill", "#f8fafc");
      labelEl.setAttribute("font-size", "22");
      labelEl.setAttribute("font-weight", "700");
      labelEl.textContent = txt;
      g.appendChild(labelEl);

      annLayer.appendChild(g);
    }

    if (!subtitle) {
      subHost.innerHTML = "";
      return;
    }
    subHost.innerHTML = `
      <div class="pvl-hud-sub-wrap">
        <div class="pvl-hud-sub">${formatSubtitleHtml(subtitle)}</div>
      </div>
    `;
  };
};

function renderShotViaPipe(page, sceneId, timeline, shot, fps, outMp4, keyframesDir, opts) {
  return new Promise((resolve, reject) => {
    fs.mkdirSync(path.dirname(outMp4), { recursive: true });
    fs.mkdirSync(keyframesDir, { recursive: true });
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

    const scalePrefix = opts.supersample > 1.01
      ? `scale=${opts.width}:${opts.height}:flags=lanczos:`
      : "scale=";
    const vfColor = isJpeg
      ? `${scalePrefix}in_color_matrix=bt601:in_range=full:out_color_matrix=bt709:out_range=tv,format=yuv420p`
      : `${scalePrefix}out_color_matrix=bt709:out_range=tv,format=yuv420p`;

    ffArgs.push("-vf", vfColor);

    if (opts.encoder === "h264_nvenc") {
      ffArgs.push("-c:v", "h264_nvenc", "-profile:v", "high", "-preset", "p4", "-rc", "vbr", "-cq", String(opts.crf), "-b:v", "0");
    } else if (opts.encoder === "h264_qsv") {
      ffArgs.push("-c:v", "h264_qsv", "-profile:v", "high", "-global_quality", String(opts.crf));
    } else {
      ffArgs.push(
        "-c:v", "libx264",
        "-profile:v", "high",
        "-level", "4.1",
        "-preset", opts.preset,
        "-crf", String(opts.crf),
        "-x264-params", "aq-mode=3:deblock=-1,-1:psy-rd=1.0,0.0"
      );
    }

    ffArgs.push(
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
      if (err && (err.code === "EPIPE" || err.code === "EOF" || err.code === "ERR_STREAM_DESTROYED")) return;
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
          renameWithRetry(tmpMp4, outMp4);
          resolve();
        } catch (err) {
          try { fs.rmSync(tmpMp4, { force: true }); } catch { /* ignore */ }
          reject(err);
        }
      } else {
        try { fs.rmSync(tmpMp4, { force: true }); } catch { /* ignore */ }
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
      const kfPoints = [0.22, 0.55, 0.85].map((r) => Math.min(shot.durationFrames - 1, Math.max(0, Math.floor(shot.durationFrames * r))));
      const firedOnce = new Set();
      const renderDomSub = opts.effectiveSubtitleMode === "dom";
      const ls = shot.lessonState || {};
      const hasContinuousAnim = Boolean(
        ls.deterministicClock
        || ls.disableStaticReuse
        || ls.start?.playing
        || ls.start?.playingFlow
        || ls.start?.modeB2DPlaying
        || ls.start?.playRayAnim
        || ls.start?.assemblyPlaying
        || ls.start?.pathPlaying
        || (ls.events || []).some((e) => e.patch?.playing || e.patch?.playingFlow || e.patch?.modeB2DPlaying || e.patch?.playRayAnim || e.patch?.assemblyPlaying || e.patch?.pathPlaying)
        || (ls.onceEvents || []).some((e) => e.patch?.playing || e.patch?.playingFlow || e.patch?.modeB2DPlaying || e.patch?.playRayAnim || e.patch?.assemblyPlaying || e.patch?.pathPlaying)
      );
      const allowStaticReuse = opts.staticReuse && !hasContinuousAnim;
      const staticSettleFrames = Math.max(24, opts.settleFrames || 36);
      let prevSig = null;
      let unchangedStreak = 0;
      let lastFrameBuf = null;
      let lastFrameHadLiveMotion = true;
      let reusedCount = 0;

      try {
        for (let f = 0; f < shot.durationFrames; f++) {
          if (ffClosed || ff.stdin.destroyed) break;
          const prevFiredSize = firedOnce.size;
          const st = computeShotFrameState(shot, f, fps, firedOnce);
          const hudSubtitle = renderDomSub ? st.activeSub : "";
          const hasActiveOverlays = (st.overlays?.spotlights?.length || 0) > 0 || (st.overlays?.annotations?.length || 0) > 0;
          const frameSig = allowStaticReuse && !hasActiveOverlays
            ? JSON.stringify([st.patch, st.camera, hudSubtitle, firedOnce.size])
            : null;
          const kfSlot = kfPoints.indexOf(f);

          let buf;
          if (
            allowStaticReuse
            && !hasActiveOverlays
            && !lastFrameHadLiveMotion
            && kfSlot === -1
            && firedOnce.size === prevFiredSize
            && frameSig !== null
            && frameSig === prevSig
            && unchangedStreak >= staticSettleFrames
            && lastFrameBuf
          ) {
            buf = lastFrameBuf;
            reusedCount += 1;
          } else {
            const evalRes = await page.evaluate(
              async ({ sid, patch, camera, subtitle, overlays, stepDt }) => {
                const dir = window.__physicsvizlab_director;
                let hasLiveMotion = false;
                if (dir && dir.has(sid)) {
                  if (patch && Object.keys(patch).length > 0) {
                    dir.applyState(sid, patch);
                  }
                  if (camera) {
                    dir.setCameraPose(sid, camera.pos, camera.target, false);
                  }
                  if (stepDt > 0 && typeof dir.stepClock === "function") {
                    dir.stepClock(sid, stepDt);
                  }
                  const live = typeof dir.getState === "function" ? dir.getState(sid) : null;
                  if (live && typeof live === "object") {
                    hasLiveMotion = Boolean(
                      live.playing === true
                      || live.playingFlow === true
                      || live.modeB2DPlaying === true
                      || live.assemblyPlaying === true
                      || live.pathPlaying === true
                      || (typeof live.windingPlaying === "string" && live.windingPlaying !== "none")
                      || live.sourceKind === "candle"
                    );
                  }
                }
                await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
                if (window.__pvlUpdateVideoHud) {
                  window.__pvlUpdateVideoHud({ subtitle, overlays });
                  await new Promise((r) => requestAnimationFrame(r));
                }
                return { hasLiveMotion };
              },
              {
                sid: sceneId,
                patch: st.patch,
                camera: st.camera,
                subtitle: hudSubtitle,
                overlays: st.overlays,
                stepDt: shot.lessonState?.deterministicClock ? 1 / fps : 0,
              }
            );
            lastFrameHadLiveMotion = Boolean(evalRes?.hasLiveMotion);

            if (ffClosed || ff.stdin.destroyed) break;
            if (kfSlot !== -1) {
              const kfBuf = await page.screenshot({ type: "png" });
              const suffix = kfSlot === 1 ? "" : `_p${kfSlot + 1}`;
              fs.writeFileSync(path.join(keyframesDir, `${shot.id}${suffix}.png`), kfBuf);
            }
            buf = isJpeg
              ? await page.screenshot({ type: "jpeg", quality: opts.jpegQuality })
              : await page.screenshot({ type: "png" });
            lastFrameBuf = buf;
            if (frameSig === prevSig && firedOnce.size === prevFiredSize) {
              unchangedStreak += 1;
            } else {
              prevSig = frameSig;
              unchangedStreak = 0;
            }
          }

          if (ffClosed || ff.stdin.destroyed) break;
          if (!ff.stdin.write(buf)) {
            await waitForDrainOrExit();
          }
        }
        if (reusedCount > 0) {
          console.log(`  [STATIC REUSE] ${shot.id}: reused ${reusedCount}/${shot.durationFrames} static frame(s)`);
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

function collectSnapshotPoints(shot) {
  const ls = shot.lessonState || {};
  const raw = [];
  const pushPt = (ratio, label) => {
    if (typeof ratio !== "number" || !Number.isFinite(ratio)) return;
    const r = Math.max(0.02, Math.min(0.96, ratio));
    raw.push({ ratio: r, label });
  };
  for (const listKey of ["events", "onceEvents"]) {
    for (const ev of ls[listKey] || []) {
      if (typeof ev.atRatio === "number") {
        pushPt(ev.atRatio, ev.atCue ? `cue:${ev.atCue}` : `${listKey}@${ev.atRatio.toFixed(2)}`);
      }
    }
  }
  if (ls.tracks && typeof ls.tracks === "object") {
    for (const kfs of Object.values(ls.tracks)) {
      if (!Array.isArray(kfs)) continue;
      for (const kf of kfs) {
        if (kf.atCue && typeof kf.at === "number") {
          pushPt(kf.at, `cue:${kf.atCue}`);
        }
      }
    }
  }
  if (Array.isArray(ls.cameraTrack)) {
    for (const kf of ls.cameraTrack) {
      if (kf.atCue && typeof kf.at === "number") {
        pushPt(kf.at, `cam:${kf.atCue}`);
      }
    }
  }
  for (const sp of shot.spotlights || []) {
    const s0 = typeof sp.startRatio === "number" ? sp.startRatio : 0;
    const s1 = typeof sp.endRatio === "number" ? sp.endRatio : 1;
    pushPt((s0 + s1) * 0.5, `hl:${sp.label || sp.startCue || "spot"}`);
  }
  for (const ann of shot.annotations || []) {
    const s0 = typeof ann.startRatio === "number" ? ann.startRatio : 0;
    const s1 = typeof ann.endRatio === "number" ? ann.endRatio : 1;
    pushPt((s0 + s1) * 0.5, `ann:${ann.text || "note"}`);
  }
  raw.sort((a, b) => a.ratio - b.ratio);
  const deduped = [];
  for (const pt of raw) {
    if (deduped.length === 0 || pt.ratio - deduped[deduped.length - 1].ratio >= 0.08) {
      deduped.push(pt);
    }
  }
  if (deduped.length === 0) {
    return [0.15, 0.45, 0.65, 0.90].map((r) => ({ ratio: r, label: `p${Math.round(r * 100)}` }));
  }
  if (deduped[0].ratio > 0.2) {
    deduped.unshift({ ratio: 0.08, label: "start" });
  }
  if (deduped[deduped.length - 1].ratio < 0.85) {
    deduped.push({ ratio: 0.92, label: "end" });
  }
  if (deduped.length > 6) {
    const picked = [];
    for (let i = 0; i < 6; i++) {
      const idx = Math.round((i * (deduped.length - 1)) / 5);
      picked.push(deduped[idx]);
    }
    return picked;
  }
  return deduped;
}

async function loadLessonPage(page, lessonFileUrl, sceneId, urlQuery, minimalHud) {
  const fullUrl = urlQuery ? `${lessonFileUrl}?${urlQuery}` : lessonFileUrl;
  await page.goto(fullUrl, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(
    (sid) => {
      const d = window.__physicsvizlab_director;
      return Boolean(d && d.has(sid) && d.getReadyStatus(sid)?.ready === true);
    },
    sceneId,
    { timeout: 30000 }
  );
  await page.evaluate(HUD_INIT_SCRIPT, {
    minimalHud,
    legacyConvexLensChrome: sceneId === "convex-lens",
  });
  const canvasRect = await page.evaluate(async () => {
    window.dispatchEvent(new Event("resize"));
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const c = document.querySelector("canvas");
    if (!c) return null;
    const r = c.getBoundingClientRect();
    return { width: r.width, height: r.height };
  });
  if (!canvasRect || canvasRect.width < 800 || canvasRect.height < 400) {
    throw new Error(`Canvas visibility self-check failed after HUD init: ${JSON.stringify(canvasRect)}`);
  }
}

async function main() {
  const args = parseArgs(process.argv);
  const tlPath = path.resolve(args.timeline);
  const timeline = JSON.parse(fs.readFileSync(tlPath, "utf-8"));
  if (!timeline.lessonHtml) {
    throw new Error("timeline.json is missing lessonHtml.");
  }

  const lessonHtmlAbs = path.resolve(timeline.lessonHtml);
  if (!fs.existsSync(lessonHtmlAbs)) {
    throw new Error(`Lesson HTML not found: ${lessonHtmlAbs}`);
  }
  const lessonFileUrl = pathToFileURL(lessonHtmlAbs).href;
  const sceneId = timeline.sceneId || "convex-lens";
  const minimalHud = Boolean(timeline.minimalHud);
  const stageOnly = Boolean(timeline.stageOnly ?? minimalHud);
  const effectiveSubtitleMode = args.subtitleMode || timeline.subtitleMode || "dom";
  args.effectiveSubtitleMode = effectiveSubtitleMode;
  args.encoder = probeWorkingEncoder(args.encoder);

  const cacheDir = path.dirname(tlPath);
  const subCacheTag = effectiveSubtitleMode === "dom" ? "" : "_clean";
  const ssTag = args.supersample > 1.01 ? `_ss${args.supersample}` : "";
  const shotsCacheDir = path.join(cacheDir, `shots_${args.width}x${args.height}${ssTag}_${args.frameFormat}_${args.encoder}_crf${args.crf}${subCacheTag}`);
  const keyframesDir = path.join(cacheDir, `keyframes_${args.width}x${args.height}`);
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
  const snapManifest = [];

  for (const { s, idx } of selectedIndices) {
    const hashKey = effectiveSubtitleMode === "dom" ? s.shotHash : (s.cleanShotHash || s.shotHash);
    const segPath = path.join(shotsCacheDir, `${s.id}_${hashKey}.mp4`);
    concatList.push(segPath);
    if (!args.force && !args.snapshotsOnly && fs.existsSync(segPath) && fs.statSync(segPath).size > 1024) {
      console.log(`[CACHE HIT] ${s.id} (${s.durationFrames}f) -> ${path.basename(segPath)}`);
    } else {
      toRender.push({ s, idx, segPath });
    }
  }

  const totalT0 = Date.now();
  if (toRender.length > 0) {
    const launchArgs = args.softwareGl
      ? ["--force-color-profile=srgb", "--disable-gpu-sandbox", "--enable-unsafe-swiftshader"]
      : ["--force-color-profile=srgb", "--use-gl=angle", "--use-angle=d3d11", "--ignore-gpu-blocklist", "--enable-webgl"];

    const browser = await chromium.launch({
      headless: true,
      args: launchArgs,
    });
    try {
      const workerCount = Math.max(1, Math.min(args.concurrency, toRender.length));
      let nextIdx = 0;

      const runWorker = async (workerId) => {
        const page = await browser.newPage({
          viewport: { width: args.width, height: args.height },
          deviceScaleFactor: args.snapshotsOnly ? 1 : args.supersample,
        });
        try {
          let loadedQuery = null;
          while (true) {
            const myIdx = nextIdx++;
            if (myIdx >= toRender.length) break;
            const item = toRender[myIdx];
            const defaultQuery = sceneId === "convex-lens" ? "mode=mode-a" : "";
            const rawQuery = item.s.lessonState?.urlQuery ?? loadedQuery ?? defaultQuery;
            const wantQuery = appendStageOnlyQuery(rawQuery, stageOnly);
            if (loadedQuery === null || item.s.lessonState?.forceReload || wantQuery !== loadedQuery) {
              console.log(`[W${workerId} LOAD] ${item.s.id} -> ?${wantQuery}`);
              await loadLessonPage(page, lessonFileUrl, sceneId, wantQuery, minimalHud);
              loadedQuery = wantQuery;
            }
            const t0 = Date.now();
            if (args.snapshotsOnly) {
              const snapPts = collectSnapshotPoints(item.s);
              const labelSummary = snapPts.map((p, idx) => `${idx + 1}:${p.label}@${Math.round(p.ratio * 100)}%`).join(", ");
              console.log(`[W${workerId} SNAPSHOTS] ${item.s.id} (${snapPts.length} cue-aligned settled frames, settle=${args.settleFrames}f: ${labelSummary})...`);
              const firedOnce = new Set();
              for (let ri = 0; ri < snapPts.length; ri++) {
                const fIdx = Math.min(item.s.durationFrames - 1, Math.max(0, Math.floor(item.s.durationFrames * snapPts[ri].ratio)));
                const st = computeShotFrameState(item.s, fIdx, fps, firedOnce, ri === 0);
                await page.evaluate(
                  async ({ sid, patch, camera, subtitle, overlays, settleFrames, stepDt }) => {
                    const dir = window.__physicsvizlab_director;
                    if (dir && dir.has(sid)) {
                      if (patch && Object.keys(patch).length > 0) dir.applyState(sid, patch);
                      if (camera) dir.setCameraPose(sid, camera.pos, camera.target, false);
                    }
                    for (let k = 0; k < settleFrames; k++) {
                      if (dir && dir.has(sid) && typeof dir.stepClock === "function") {
                        dir.stepClock(sid, stepDt);
                      }
                      await new Promise((r) => requestAnimationFrame(r));
                    }
                    if (window.__pvlUpdateVideoHud) {
                      window.__pvlUpdateVideoHud({ subtitle, overlays });
                      await new Promise((r) => requestAnimationFrame(r));
                    }
                  },
                  {
                    sid: sceneId,
                    patch: st.patch,
                    camera: st.camera,
                    subtitle: effectiveSubtitleMode === "none" ? "" : st.activeSub,
                    overlays: st.overlays,
                    settleFrames: args.settleFrames,
                    stepDt: 1 / fps,
                  }
                );
                const snapFile = `snap_${item.s.id}_${ri + 1}.png`;
                const buf = await page.screenshot({ type: "png" });
                fs.writeFileSync(path.join(keyframesDir, snapFile), buf);
                snapManifest.push({
                  order: item.idx * 100 + ri,
                  file: snapFile,
                  shotId: item.s.id,
                  label: snapPts[ri].label,
                  ratio: Number(snapPts[ri].ratio.toFixed(3)),
                  sec: Number((fIdx / fps).toFixed(2)),
                  subtitle: st.activeSub || "",
                });
              }
              continue;
            }
            console.log(`[W${workerId} RENDER] ${item.s.id} (${item.s.durationFrames}f, ${item.s.durationSec}s) @ ${args.width}x${args.height} [${args.encoder}/${effectiveSubtitleMode}]...`);
            await renderShotViaPipe(page, sceneId, timeline, item.s, fps, item.segPath, keyframesDir, args);
            const dt = ((Date.now() - t0) / 1000).toFixed(1);
            const rfps = (item.s.durationFrames / Math.max(0.1, (Date.now() - t0) / 1000)).toFixed(1);
            console.log(`[W${workerId} DONE]   ${item.s.id} in ${dt}s (${rfps} fps)`);
          }
        } finally {
          await page.close();
        }
      };

      await Promise.all(Array.from({ length: workerCount }, (_, idx) => runWorker(idx + 1)));
    } finally {
      await browser.close();
    }
  }

  if (args.snapshotsOnly) {
    snapManifest.sort((a, b) => a.order - b.order);
    const manifestPath = path.join(keyframesDir, "snap_manifest.json");
    fs.writeFileSync(manifestPath, JSON.stringify(snapManifest, null, 2), "utf-8");
    const contactScript = path.join(SCRIPT_DIR, "make-contact-sheet.py");
    const contactOut = path.join(keyframesDir, "contact_sheet.png");
    if (fs.existsSync(contactScript) && snapManifest.length > 0) {
      try {
        const contactArgs = [contactScript, "--manifest", manifestPath, "--out", contactOut];
        if (args.grid) contactArgs.push("--grid");
        execFileSync(resolvePythonBin(), contactArgs, { stdio: "inherit" });
      } catch (err) {
        console.warn(`[WARN] Contact sheet generation skipped: ${err?.message || err}`);
      }
    }
    console.log(`[OK] Snapshots saved to ${keyframesDir}`);
    return;
  }

  const outMp4 = path.resolve(args.out);
  const tmpOutMp4 = `${outMp4}.tmp.mp4`;
  fs.mkdirSync(path.dirname(outMp4), { recursive: true });
  const listFile = path.join(cacheDir, `concat_${args.width}x${args.height}_${args.encoder}_crf${args.crf}${subCacheTag}.txt`);
  const escapeConcatPath = (p) => p.replace(/\\/g, "/").replace(/'/g, "'\\''");
  fs.writeFileSync(listFile, concatList.map((p) => `file '${escapeConcatPath(p)}'`).join("\n") + "\n", "utf-8");

  let assTarget = null;
  if (effectiveSubtitleMode === "ass") {
    if (args.onlyShots) {
      assTarget = writeSubsetAssFile(path.join(cacheDir, "subset_mux.ass"), timeline, selectedIndices, fps);
    } else if (timeline.assFile && fs.existsSync(timeline.assFile)) {
      assTarget = path.resolve(timeline.assFile);
    } else {
      assTarget = writeSubsetAssFile(path.join(cacheDir, "full_mux.ass"), timeline, selectedIndices, fps);
    }
  }
  const burnAss = Boolean(assTarget);
  const muxArgs = ["-y", "-f", "concat", "-safe", "0", "-i", listFile];
  if (burnAss) {
    const assEscaped = escapeFfmpegFilterPath(assTarget);
    console.log(`[MUX+ASS] Burning decoupled ASS subtitles from ${path.basename(assTarget)}...`);
    muxArgs.push("-vf", `ass='${assEscaped}',format=yuv420p`);
    if (args.encoder === "h264_nvenc") {
      muxArgs.push("-c:v", "h264_nvenc", "-profile:v", "high", "-preset", "p4", "-rc", "vbr", "-cq", String(args.crf), "-b:v", "0");
    } else if (args.encoder === "h264_qsv") {
      muxArgs.push("-c:v", "h264_qsv", "-profile:v", "high", "-global_quality", String(args.crf));
    } else {
      muxArgs.push("-c:v", "libx264", "-profile:v", "high", "-level", "4.1", "-preset", "fast", "-crf", String(args.crf));
    }
    muxArgs.push("-pix_fmt", "yuv420p", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv");
  } else {
    muxArgs.push("-c:v", "copy");
  }

  if (args.loudnorm) {
    console.log(`[MUX+LOUDNORM] Concatenating ${concatList.length} shots with EBU R128 (-16 LUFS)...`);
    muxArgs.push("-af", "loudnorm=I=-16:TP=-1.5:LRA=11", "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-ac", "2");
  } else {
    muxArgs.push("-c:a", "copy");
  }
  muxArgs.push("-movflags", "+faststart", tmpOutMp4);
  execFileSync("ffmpeg", muxArgs, { stdio: "inherit" });

  renameWithRetry(tmpOutMp4, outMp4);
  const sizeMb = (fs.statSync(outMp4).size / (1024 * 1024)).toFixed(2);
  const elapsed = ((Date.now() - totalT0) / 1000).toFixed(1);
  console.log(`[OK] Rendered ${outMp4} (${sizeMb} MB) in ${elapsed}s`);
  if (args.runQa) {
    runAudioVideoQa(outMp4);
  }
}

export { escapeFfmpegFilterPath, fmtAssTime, parseArgs };

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
