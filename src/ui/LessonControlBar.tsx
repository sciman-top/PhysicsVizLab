import { useState, type ReactNode } from 'react';
import {
  QUALITY_PROFILES,
  type QualityMode,
  type QualityTier,
} from '../render/qualityGovernor';

const QUALITY_ORDER: readonly QualityMode[] = ['auto', 'high', 'balanced', 'safe'];

/**
 * Shared 3D quality-tier state machine for interactive classroom lessons.
 */
export function useQualityMode(initial: QualityMode = 'auto') {
  const [qualityMode, setQualityMode] = useState<QualityMode>(initial);
  const [activeTier, setActiveTier] = useState<QualityTier>('balanced');

  const cycleQualityMode = () => {
    setQualityMode((current) => {
      const idx = QUALITY_ORDER.indexOf(current);
      return QUALITY_ORDER[(idx + 1) % QUALITY_ORDER.length] ?? 'auto';
    });
  };

  const qualityLabel = qualityMode === 'auto'
    ? `画质: 自动(${QUALITY_PROFILES[activeTier].label})`
    : `画质: ${QUALITY_PROFILES[qualityMode].label}`;

  return {
    qualityMode,
    activeTier,
    setActiveTier,
    cycleQualityMode,
    qualityLabel,
  };
}

type LessonControlBarProps = {
  className?: string;
  ariaLabel?: string;
  children: ReactNode;
};

/**
 * Unified bottom classroom control bar container (P1-3).
 */
export function LessonControlBar({
  className = 'standalone-bar',
  ariaLabel = '动画控制',
  children,
}: LessonControlBarProps) {
  return (
    <section className={className} aria-label={ariaLabel} data-video-chrome="hide">
      {children}
    </section>
  );
}
