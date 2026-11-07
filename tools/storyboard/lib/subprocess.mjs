import { spawn } from 'node:child_process';

/**
 * Run a child process to completion.
 *
 * Every storyboard pipeline step must terminate: a hung FFmpeg or a hung
 * sub-gate used to hang the whole chain with no diagnostics. `timeoutMs` kills
 * the child and rejects; the default is deliberately generous (the pipeline's
 * slowest legitimate step is a full keyframe re-render).
 *
 * With the default stdio the child's output is captured and reported in the
 * rejection message; pass `stdio: 'inherit'` to stream a sub-gate's live
 * output through (then stdout/stderr are empty strings).
 */
export function run(command, args, { timeoutMs = 20 * 60_000, stdio } = {}) {
  return new Promise((resolveRun, reject) => {
    const child = spawn(command, args, { stdio: stdio ?? ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    let settled = false;
    const finish = (fn) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      fn();
    };
    const timer = timeoutMs > 0
      ? setTimeout(() => {
        child.kill('SIGKILL');
        finish(() => reject(new Error(`${command} timed out after ${timeoutMs} ms`)));
      }, timeoutMs)
      : null;
    child.stdout?.on('data', (chunk) => { stdout += chunk; });
    child.stderr?.on('data', (chunk) => { stderr += chunk; });
    child.on('error', (error) => finish(() => reject(error)));
    child.on('exit', (code) => finish(() => {
      if (code === 0) resolveRun({ stdout, stderr });
      else reject(new Error(`${command} exited ${code}: ${(stderr || stdout).slice(-800)}`));
    }));
  });
}

/**
 * Probe a video file with ffprobe and return the first video stream plus the
 * container format. Sampling and verification must be derived from the real
 * file, never from the profile that produced it.
 */
export async function probeVideo(file, {
  ffprobePath = process.env.FFPROBE_PATH || 'ffprobe',
  entries = 'stream=width,height,nb_frames,avg_frame_rate',
  countFrames = false,
  timeoutMs = 60_000,
} = {}) {
  const { stdout } = await run(ffprobePath, [
    '-v', 'error',
    ...(countFrames ? ['-count_frames'] : []),
    '-select_streams', 'v:0',
    '-show_entries', entries,
    '-of', 'json',
    file,
  ], { timeoutMs });
  const parsed = JSON.parse(stdout);
  const stream = parsed.streams?.find((entry) => entry.codec_type === 'video') ?? parsed.streams?.[0];
  if (!stream) throw new Error(`ffprobe found no video stream in ${file}`);
  return { stream, format: parsed.format ?? null };
}
