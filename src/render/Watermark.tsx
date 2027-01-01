import { useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import {
  getWatermarkVisible,
  subscribeWatermark,
  toggleWatermark,
  WATERMARK_LINES,
} from '../runtime/watermarkStore';

export type WatermarkApi = {
  visible: boolean;
  toggle: () => void;
};

/** Shared watermark preference (docs/04): default visible, toggleable, one value per app. */
export function useWatermark(): WatermarkApi {
  const renderOnly = typeof window !== 'undefined'
    && new URLSearchParams(window.location.search).get('render') === '1';
  const storedVisible = useSyncExternalStore(subscribeWatermark, getWatermarkVisible, getWatermarkVisible);
  return {
    // Production capture must not inherit a hidden localStorage preference;
    // the render-only URL is the canonical film boundary and always includes
    // the authored watermark.
    visible: renderOnly || storedVisible,
    toggle: toggleWatermark,
  };
}

const NativeMutationObserver = typeof MutationObserver === 'function' ? MutationObserver : null;
const nativeAttachShadow = typeof Element !== 'undefined' && typeof Element.prototype.attachShadow === 'function'
  ? Element.prototype.attachShadow
  : null;

const LOCKED_HOST_STYLE = [
  'position:absolute!important',
  'top:auto!important',
  'left:auto!important',
  'right:1.4%!important',
  'bottom:2%!important',
  'z-index:2147483647!important',
  'display:block!important',
  'visibility:visible!important',
  'opacity:1!important',
  'width:auto!important',
  'height:auto!important',
  'min-width:0!important',
  'min-height:0!important',
  'max-width:none!important',
  'max-height:none!important',
  'margin:0!important',
  'padding:0!important',
  'border:0!important',
  'overflow:visible!important',
  'pointer-events:none!important',
  'user-select:none!important',
  '-webkit-user-select:none!important',
  'transform:none!important',
  'scale:1!important',
  'translate:0 0!important',
  'rotate:0deg!important',
  'clip:auto!important',
  'clip-path:none!important',
  'filter:none!important',
  'mask:none!important',
  'mask-image:none!important',
  '-webkit-mask-image:none!important',
  'content-visibility:visible!important',
  'contain:none!important',
].join(';');

// W3C CSS Cascading Level 4/5: `!important` rules inside `:host` outrank
// outer-document `!important` rules, blocking 1-line external CSS attacks
// such as `scale: 0 !important`, `filter: opacity(0) !important`, `width: 0 !important`,
// `translate: 9999px 0 !important`, or `content-visibility: hidden !important`.
const SHADOW_WATERMARK_CSS = `
:host {
  all: initial !important;
  position: absolute !important;
  top: auto !important;
  left: auto !important;
  right: 1.4% !important;
  bottom: 2% !important;
  z-index: 2147483647 !important;
  display: block !important;
  visibility: visible !important;
  opacity: 1 !important;
  width: auto !important;
  height: auto !important;
  min-width: 0 !important;
  min-height: 0 !important;
  max-width: none !important;
  max-height: none !important;
  margin: 0 !important;
  padding: 0 !important;
  border: 0 !important;
  overflow: visible !important;
  transform: none !important;
  scale: 1 !important;
  translate: 0 0 !important;
  rotate: 0deg !important;
  clip: auto !important;
  clip-path: none !important;
  filter: none !important;
  mask: none !important;
  mask-image: none !important;
  -webkit-mask-image: none !important;
  content-visibility: visible !important;
  contain: none !important;
  pointer-events: none !important;
  user-select: none !important;
  -webkit-user-select: none !important;
}
.p {
  display: grid;
  gap: 2px;
  padding: 0.7em 1em;
  border-radius: 10px;
  background: rgba(5, 13, 24, 0.72);
  color: #cfe0ee;
  font-family: "Inter Variable", "Noto Sans SC", "PingFang SC", "Microsoft YaHei", system-ui, sans-serif;
  font-size: clamp(11px, 1.05cqw, 18px);
  line-height: 1.35;
  text-align: right;
  pointer-events: none;
  user-select: none;
}
.p span {
  display: block;
}
`;

function restoreLockedHost(el: HTMLElement): void {
  if (el.getAttribute('data-testid') !== 'watermark') el.setAttribute('data-testid', 'watermark');
  if (el.hidden) el.hidden = false;
  if (el.getAttribute('style') !== LOCKED_HOST_STYLE) {
    el.setAttribute('style', LOCKED_HOST_STYLE);
  }
}

function populateShadowRoot(shadow: ShadowRoot, lines: readonly string[]): void {
  shadow.textContent = '';
  const style = document.createElement('style');
  style.textContent = SHADOW_WATERMARK_CSS;
  const pill = document.createElement('div');
  pill.className = 'p';
  for (const line of lines) {
    const span = document.createElement('span');
    span.textContent = line;
    pill.appendChild(span);
  }
  shadow.append(style, pill);
}

/**
 * The three-line watermark. Rendered **inside** the stage frame so it is part of
 * the delivered picture rather than an overlay that disappears on capture.
 *
 * In standalone offline deliverables (`locked`), renders inside a Closed Shadow DOM
 * with inline `!important` cascade lock and an event-driven `MutationObserver`
 * self-healing guard (zero timers, zero per-frame cost):
 * - External `<style>.watermark { display: none !important; }</style>` cannot match
 *   or pierce the closed shadow root.
 * - Deleting the host node, wiping `textContent`, or mutating inline styles
 *   triggers immediate self-healing.
 */
const attachedShadows = new WeakMap<HTMLElement, ShadowRoot>();

export function Watermark({
  visible,
  lines = WATERMARK_LINES,
  locked,
}: {
  visible: boolean;
  lines?: readonly string[];
  locked?: boolean;
}) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const linesKey = JSON.stringify(lines);
  const isLocked = locked ?? (typeof __PVL_ONLY_SCENE__ !== 'undefined' && __PVL_ONLY_SCENE__ !== null);

  useLayoutEffect(() => {
    if (!visible || !isLocked) return;
    const el = hostRef.current;
    const parent = el?.parentElement;
    if (!el || !parent) return;

    const currentLines = JSON.parse(linesKey) as string[];
    restoreLockedHost(el);
    let shadow = attachedShadows.get(el) ?? null;
    if (!shadow && nativeAttachShadow) {
      shadow = nativeAttachShadow.call(el, { mode: 'closed' });
      attachedShadows.set(el, shadow);
    }
    if (shadow) {
      populateShadowRoot(shadow, currentLines);
    }

    if (!NativeMutationObserver) return;

    let restoring = false;
    const heal = (restoreShadowContent = false) => {
      if (restoring) return;
      restoring = true;
      try {
        selfObserver.disconnect();
        parentObserver.disconnect();
        shadowObserver?.disconnect();
        if (!parent.contains(el)) {
          parent.appendChild(el);
        }
        restoreLockedHost(el);
        if (restoreShadowContent && shadow) {
          populateShadowRoot(shadow, currentLines);
        }
      } finally {
        selfObserver.observe(el, { attributes: true });
        parentObserver.observe(parent, { childList: true });
        if (shadowObserver && shadow) {
          shadowObserver.observe(shadow, {
            childList: true,
            subtree: true,
            attributes: true,
            characterData: true,
          });
        }
        restoring = false;
      }
    };

    const selfObserver = new NativeMutationObserver(() => heal(false));
    const parentObserver = new NativeMutationObserver(() => {
      if (!parent.contains(el)) heal(false);
    });
    const shadowObserver = shadow
      ? new NativeMutationObserver(() => heal(true))
      : null;

    selfObserver.observe(el, { attributes: true });
    parentObserver.observe(parent, { childList: true });
    if (shadowObserver && shadow) {
      shadowObserver.observe(shadow, {
        childList: true,
        subtree: true,
        attributes: true,
        characterData: true,
      });
    }

    return () => {
      selfObserver.disconnect();
      parentObserver.disconnect();
      shadowObserver?.disconnect();
    };
  }, [visible, isLocked, linesKey]);

  if (!visible) return null;
  if (isLocked) {
    return <div ref={hostRef} data-testid="watermark" aria-label="课程水印" />;
  }
  return (
    <aside className="watermark" data-testid="watermark" aria-label="课程水印">
      {lines.map((line) => <span key={line}>{line}</span>)}
    </aside>
  );
}
