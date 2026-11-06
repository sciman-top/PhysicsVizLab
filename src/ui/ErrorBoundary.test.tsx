import { describe, expect, it } from 'vitest';
import { renderToString } from 'react-dom/server';
import { ErrorBoundary } from './ErrorBoundary';

describe('ErrorBoundary', () => {
  it('renders children when nothing has failed', () => {
    const html = renderToString(
      <ErrorBoundary>
        <p>场景内容</p>
      </ErrorBoundary>,
    );
    expect(html).toContain('场景内容');
    expect(html).not.toContain('scene-error');
  });

  it('exposes a diagnosable fallback contract', () => {
    const boundary = new ErrorBoundary({ children: null });
    boundary.state = { error: new Error('WebGL context lost') };
    const html = renderToString(boundary.render());
    expect(html).toContain('场景加载失败');
    expect(html).toContain('WebGL context lost');
    expect(html).toContain('重试');
    expect(html).toContain('重新加载页面');
  });
});
