import type { ReactNode } from 'react';
import { Watermark } from '../render/Watermark';

/**
 * The 16:9 film stage.
 *
 * This is the single most important structural component in the project, and it
 * was missing until 0.4. Everything inside `StageFrame` is what the delivered
 * animation shows; everything outside it is a studio control that must never
 * appear in the output.
 *
 * Why it exists: the first honest keyframe capture measured 857×1085 (portrait)
 * for the rheostat, 891×475 for Joule and 891×584 for the motor — none of them
 * 16:9, while docs/00 promises 1920×1080. Composition decisions made in a frame
 * that is not the delivery frame do not transfer to the film. The earlier media
 * export compounded this by screenshotting the *whole page*, so the "video" was
 * a screen recording of a web page with nav bars, sliders and a focus ring.
 *
 * Rules:
 *   - exactly 16:9 (`aspect-ratio`), never driven by content height;
 *   - contains the watermark, so it is burned into the film;
 *   - contains no interactive control;
 *   - is the only element the capture path snapshots.
 */
export function StageFrame({ children, watermark = false }: { children: ReactNode; watermark?: boolean }) {
  return (
    <div className="stage-frame" data-testid="stage-frame" data-stage-contract="16:9">
      <div className="stage-content">{children}</div>
      <Watermark visible={watermark} />
    </div>
  );
}
