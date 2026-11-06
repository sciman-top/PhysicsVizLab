import { useEffect, useRef } from 'react';
import { evaluateMotor, type MotorOptions, type MotorState } from '../domain/dc-motor';

type MotorCanvasProps = Omit<MotorOptions, 'timeSeconds'> & {
  timeSeconds: number;
  showB?: boolean;
  showI?: boolean;
  showF?: boolean;
};

const WIDTH = 960;
const HEIGHT = 560;

function drawArrow(context: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number, color: string, label: string) {
  const angle = Math.atan2(y2 - y1, x2 - x1);
  context.save();
  context.strokeStyle = color;
  context.fillStyle = color;
  context.lineWidth = 4;
  context.beginPath();
  context.moveTo(x1, y1);
  context.lineTo(x2, y2);
  context.stroke();
  context.beginPath();
  context.moveTo(x2, y2);
  context.lineTo(x2 - 14 * Math.cos(angle - Math.PI / 6), y2 - 14 * Math.sin(angle - Math.PI / 6));
  context.lineTo(x2 - 14 * Math.cos(angle + Math.PI / 6), y2 - 14 * Math.sin(angle + Math.PI / 6));
  context.closePath();
  context.fill();
  context.font = '700 20px system-ui, sans-serif';
  context.fillText(label, x2 + 10, y2 - 8);
  context.restore();
}

function drawMotor(context: CanvasRenderingContext2D, state: MotorState, showB: boolean, showI: boolean, showF: boolean) {
  context.clearRect(0, 0, WIDTH, HEIGHT);
  const background = context.createLinearGradient(0, 0, WIDTH, HEIGHT);
  background.addColorStop(0, '#071827');
  background.addColorStop(1, '#10283c');
  context.fillStyle = background;
  context.fillRect(0, 0, WIDTH, HEIGHT);

  const cx = WIDTH * 0.52;
  const cy = HEIGHT * 0.53;
  const magnetWidth = 150;
  const magnetHeight = 290;
  const magnetY = cy - magnetHeight / 2;
  const leftX = cx - 300;
  const rightX = cx + 150;

  context.save();
  context.fillStyle = '#182d45';
  context.fillRect(leftX - 26, magnetY - 22, magnetWidth + 52, magnetHeight + 44);
  context.fillRect(rightX - 26, magnetY - 22, magnetWidth + 52, magnetHeight + 44);
  const leftGradient = context.createLinearGradient(leftX, 0, leftX + magnetWidth, 0);
  leftGradient.addColorStop(0, '#0b1020');
  leftGradient.addColorStop(1, '#2d5593');
  context.fillStyle = leftGradient;
  context.roundRect(leftX, magnetY, magnetWidth, magnetHeight, 18);
  context.fill();
  const rightGradient = context.createLinearGradient(rightX, 0, rightX + magnetWidth, 0);
  rightGradient.addColorStop(0, '#8a1b2d');
  rightGradient.addColorStop(1, '#3b0e1f');
  context.fillStyle = rightGradient;
  context.roundRect(rightX, magnetY, magnetWidth, magnetHeight, 18);
  context.fill();
  context.fillStyle = '#e7eef8';
  context.font = '800 42px system-ui, sans-serif';
  context.textAlign = 'center';
  context.fillText(state.magneticDirection < 0 ? 'N' : 'S', leftX + magnetWidth / 2, cy + 14);
  context.fillText(state.magneticDirection < 0 ? 'S' : 'N', rightX + magnetWidth / 2, cy + 14);
  context.font = '700 18px system-ui, sans-serif';
  context.fillStyle = '#9fb6cf';
  context.fillText('磁场 B', cx, magnetY - 32);
  context.restore();

  context.save();
  context.translate(cx, cy);
  context.rotate(state.theta);
  context.strokeStyle = '#f5a66f';
  context.lineWidth = 14;
  context.beginPath();
  context.ellipse(0, 0, 128, 195, 0, 0, Math.PI * 2);
  context.stroke();
  context.strokeStyle = state.currentActive ? '#ff677e' : '#7f91a4';
  context.lineWidth = 6;
  context.beginPath();
  context.ellipse(0, 0, 106, 175, 0, 0, Math.PI * 2);
  context.stroke();
  context.fillStyle = '#d6e0ec';
  context.fillRect(-18, -226, 36, 452);
  context.fillStyle = state.currentDirection < 0 ? '#38bdf8' : '#fb7185';
  context.fillRect(-25, -226, 50, 15);
  context.fillRect(-25, 211, 50, 15);
  context.restore();

  const wireColor = state.currentActive ? '#facc15' : '#7f91a4';
  if (showB) drawArrow(context, cx - 65, cy - 188, cx + 65, cy - 188, '#4ade80', state.magneticDirection < 0 ? 'B →' : 'B ←');
  if (showI) {
    drawArrow(context, cx - 108, cy + 55, cx - 108, cy - 55, wireColor, 'I');
    drawArrow(context, cx + 108, cy - 55, cx + 108, cy + 55, wireColor, 'I');
  }
  if (showF && state.forceDirection !== 0) {
    const force = state.forceDirection * 65;
    drawArrow(context, cx - 108, cy + 12, cx - 108, cy + 12 + force, '#c084fc', 'F');
    drawArrow(context, cx + 108, cy - 12, cx + 108, cy - 12 - force, '#c084fc', 'F');
  }

  context.save();
  context.fillStyle = '#dce8f4';
  context.textAlign = 'left';
  context.font = '800 26px system-ui, sans-serif';
  context.fillText(`直流电动机 · t = ${state.timeSeconds.toFixed(2)} s`, 32, 42);
  context.font = '600 18px system-ui, sans-serif';
  context.fillStyle = '#adc0d5';
  context.fillText(`θ ${state.theta.toFixed(2)} rad   ω ${state.omega.toFixed(3)} rad/s   τ ${state.torque.toFixed(4)}`, 32, HEIGHT - 44);
  context.fillText('B / I / F 为教学方向示意；运动采用近似转动模型。', 32, HEIGHT - 16);
  context.restore();
}

export function MotorCanvas({ timeSeconds, mode = 'commutator', reverseMagnetic = false, reversePower = false, manualSwap = false, showB = true, showI = true, showF = true }: MotorCanvasProps) {
  const ref = useRef<HTMLCanvasElement>(null);
  const state = evaluateMotor({ timeSeconds, mode, reverseMagnetic, reversePower, manualSwap });

  useEffect(() => {
    const canvas = ref.current;
    const context = canvas?.getContext('2d');
    if (!canvas || !context) return;
    canvas.width = WIDTH;
    canvas.height = HEIGHT;
    drawMotor(context, state, showB, showI, showF);
  }, [state, showB, showI, showF]);

  const downloadCurrentFrame = () => {
    const canvas = ref.current;
    if (!canvas) return;
    const link = document.createElement('a');
    link.href = canvas.toDataURL('image/png');
    link.download = `dc-motor-t${state.timeSeconds.toFixed(2).replace('.', '_')}.png`;
    link.click();
  };

  return (
    <div className="motor-canvas-wrap">
      <canvas
        ref={ref}
        className="motor-canvas"
        aria-label="直流电动机 2.5D 教学画面"
        data-testid="motor-canvas"
        data-mode={state.mode}
        data-current-direction={state.currentDirection}
        data-force-direction={state.forceDirection}
        data-theta={state.theta.toFixed(6)}
      />
      <button type="button" className="camera-reset motor-download" onClick={downloadCurrentFrame}>下载当前图</button>
    </div>
  );
}
