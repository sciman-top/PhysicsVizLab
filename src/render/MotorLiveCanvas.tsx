import { useEffect, useRef } from 'react';
import {
  createMotorSimState,
  snapshotMotorSimState,
  stepMotorSimState,
  type MotorMode,
  type MotorSimState,
  type MotorState,
} from '../domain/dc-motor';
import {
  drawMotor25D,
  MOTOR_LOGICAL_HEIGHT,
  MOTOR_LOGICAL_WIDTH,
} from './MotorCanvas';
import { bindPageVisibilityPause, computeCappedPixelRatio } from './qualityGovernor';

type MotorLiveCanvasProps = {
  mode: MotorMode;
  reverseMagnetic: boolean;
  reversePower: boolean;
  manualSwap: boolean;
  showB: boolean;
  showI: boolean;
  showF: boolean;
  playing: boolean;
  speed: number;
  resetSignal: number;
};

/**
 * Live continuous-time 2.5D DC motor canvas for the standalone classroom lesson.
 *
 * Uses the exact same dynamics (`src/domain/dc-motor.ts`) and 2.5D painter
 * (`drawMotor25D`) as the 12 s film track, but integrates continuously in a
 * zero-re-render rAF loop so manual commutation and mid-run polarity reversals
 * preserve rotor angle & angular momentum instead of rewinding from t = 0.
 */
export function MotorLiveCanvas({
  mode,
  reverseMagnetic,
  reversePower,
  manualSwap,
  showB,
  showI,
  showF,
  playing,
  speed,
  resetSignal,
}: MotorLiveCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const simRef = useRef<MotorSimState>(createMotorSimState());
  const paramsRef = useRef({
    mode,
    reverseMagnetic,
    reversePower,
    manualSwap,
    showB,
    showI,
    showF,
    playing,
    speed,
  });
  const kickRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    paramsRef.current = {
      mode,
      reverseMagnetic,
      reversePower,
      manualSwap,
      showB,
      showI,
      showF,
      playing,
      speed,
    };
    kickRef.current?.();
  }, [mode, reverseMagnetic, reversePower, manualSwap, showB, showI, showF, playing, speed]);

  useEffect(() => {
    simRef.current = createMotorSimState();
    kickRef.current?.();
  }, [resetSignal]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext('2d');
    if (!canvas || !context) return;

    let disposed = false;
    let rafId = 0;
    let lastNow: number | null = null;
    let lastWidth = 0;
    let lastHeight = 0;
    let lastDpr = 0;

    let pageHidden = typeof document !== 'undefined' && document.hidden;

    const syncBackingSize = () => {
      const rect = canvas.getBoundingClientRect();
      const displayWidth = Math.max(1, Math.round(rect.width));
      const displayHeight = Math.max(1, Math.round(rect.height));
      const dpr = computeCappedPixelRatio(displayHeight, window.devicePixelRatio || 1, 'balanced');
      const backingWidth = Math.round(displayWidth * dpr);
      const backingHeight = Math.round(displayHeight * dpr);
      if (backingWidth !== lastWidth || backingHeight !== lastHeight || dpr !== lastDpr) {
        canvas.width = backingWidth;
        canvas.height = backingHeight;
        lastWidth = backingWidth;
        lastHeight = backingHeight;
        lastDpr = dpr;
      }
      context.setTransform(
        backingWidth / MOTOR_LOGICAL_WIDTH,
        0,
        0,
        backingHeight / MOTOR_LOGICAL_HEIGHT,
        0,
        0,
      );
    };

    const syncMetrics = (state: MotorState) => {
      canvas.dataset.mode = state.mode;
      canvas.dataset.currentDirection = String(state.currentDirection);
      canvas.dataset.forceDirection = String(state.forceDirection);
      canvas.dataset.manualSwap = String(state.manualSwap);
      canvas.dataset.theta = state.theta.toFixed(6);
      canvas.dataset.omega = state.omega.toFixed(6);
      canvas.dataset.torque = state.torque.toFixed(6);
      canvas.dataset.timeSeconds = state.timeSeconds.toFixed(6);
    };

    const renderSnapshot = () => {
      if (disposed) return;
      const p = paramsRef.current;
      const state = snapshotMotorSimState(simRef.current, {
        mode: p.mode,
        reverseMagnetic: p.reverseMagnetic,
        reversePower: p.reversePower,
        manualSwap: p.manualSwap,
      });
      syncBackingSize();
      drawMotor25D(context, state, p.showB, p.showI, p.showF, true);
      syncMetrics(state);
    };

    const tick = (now: number) => {
      rafId = 0;
      if (disposed || pageHidden) {
        lastNow = null;
        return;
      }
      const p = paramsRef.current;
      const dtReal = lastNow !== null && now > lastNow
        ? Math.min((now - lastNow) / 1000, 0.05)
        : 0;
      const state = p.playing && dtReal > 0
        ? stepMotorSimState(simRef.current, dtReal * p.speed, {
            mode: p.mode,
            reverseMagnetic: p.reverseMagnetic,
            reversePower: p.reversePower,
            manualSwap: p.manualSwap,
          })
        : snapshotMotorSimState(simRef.current, {
            mode: p.mode,
            reverseMagnetic: p.reverseMagnetic,
            reversePower: p.reversePower,
            manualSwap: p.manualSwap,
          });
      syncBackingSize();
      drawMotor25D(context, state, p.showB, p.showI, p.showF, true);
      syncMetrics(state);

      if (p.playing && !pageHidden) {
        lastNow = now;
        rafId = requestAnimationFrame(tick);
      } else {
        lastNow = null;
      }
    };

    const kick = () => {
      if (disposed) return;
      if (paramsRef.current.playing && !pageHidden) {
        if (rafId === 0) {
          lastNow = null;
          rafId = requestAnimationFrame(tick);
        }
      } else {
        if (rafId !== 0) {
          cancelAnimationFrame(rafId);
          rafId = 0;
        }
        lastNow = null;
        if (!pageHidden) renderSnapshot();
      }
    };

    kickRef.current = kick;
    const unbindVisibility = bindPageVisibilityPause(
      () => {
        pageHidden = true;
        if (rafId !== 0) {
          cancelAnimationFrame(rafId);
          rafId = 0;
        }
        lastNow = null;
      },
      () => {
        pageHidden = false;
        kick();
      },
    );
    const observer = new ResizeObserver(() => {
      if (!pageHidden) renderSnapshot();
    });
    observer.observe(canvas);
    kick();

    return () => {
      disposed = true;
      unbindVisibility();
      kickRef.current = null;
      if (rafId !== 0) cancelAnimationFrame(rafId);
      observer.disconnect();
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      className="motor-canvas"
      aria-label="直流电动机 2.5D 实时教学画面"
      data-testid="motor-canvas"
    />
  );
}
