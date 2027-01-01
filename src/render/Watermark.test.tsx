import { describe, expect, it } from 'vitest';
import { renderToString } from 'react-dom/server';
import { Watermark } from './Watermark';
import { WATERMARK_LINES } from '../runtime/watermarkStore';

describe('Watermark', () => {
  it('keeps the three user-authored lines byte-for-byte', () => {
    // docs/04: the third line keeps the author's original quote glyphs and no
    // agent may rewrite these lines. This assertion is the guard.
    expect(WATERMARK_LINES).toEqual([
      '广州番禺王耀强',
      '公众号:sciman逸居',
      '初中物理教研”Q群:323728546',
    ]);
  });

  it('renders all three lines by default and nothing when hidden', () => {
    const shown = renderToString(<Watermark visible />);
    expect(shown).toContain('广州番禺王耀强');
    expect(shown).toContain('公众号:sciman逸居');
    expect(shown).toContain('初中物理教研”Q群:323728546');
    expect(renderToString(<Watermark visible={false} />)).toBe('');
  });

  it('is a configuration surface, not part of an image asset', () => {
    // The component renders text nodes; there is no <img> or base64 payload, so
    // the watermark can never end up baked into the GLB or an exported frame.
    const html = renderToString(<Watermark visible />);
    expect(html).not.toContain('<img');
    expect(html).not.toContain('data:image');
  });

  it('renders a locked Shadow DOM host anchor in standalone offline mode', () => {
    const html = renderToString(<Watermark visible locked />);
    expect(html).toContain('data-testid="watermark"');
    expect(html).toContain('aria-label="课程水印"');
    expect(html).not.toContain('class="watermark"');
  });
});
