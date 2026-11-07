import { Component, type ErrorInfo, type ReactNode } from 'react';

/**
 * Last-resort render boundary.
 *
 * docs/01 requires a diagnosable error state instead of a black screen, and
 * docs/11 records that V1/V1.1 shipped exactly that failure: the WebGL path
 * threw, React unmounted the tree, and the classroom saw a blank page. The
 * WebGL2-absent and GLB-failure paths are already handled inside HelixCanvas;
 * this boundary covers everything else (driver-specific renderer constructor
 * throws, shader compile failures surfacing as exceptions, bad scene data).
 */
type Props = {
  children: ReactNode;
  /** Optional label shown in the fallback, e.g. the scene name. */
  label?: string;
  onError?: (error: Error, info: ErrorInfo) => void;
};

type State = { error: Error | null };

export class ErrorBoundary extends Component<Props, State> {
  override state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    this.props.onError?.(error, info);
  }

  private handleRetry = () => {
    this.setState({ error: null });
  };

  override render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <section className="scene-error" role="alert" data-testid="scene-error">
        <h2>场景加载失败</h2>
        <p>
          {this.props.label ?? '当前场景'}未能启动。可以重试当前场景，或根据下方信息定位渲染问题。
        </p>
        <pre className="scene-error-detail">{error.message}</pre>
        <div className="scene-error-actions">
          <button type="button" className="primary-action" onClick={this.handleRetry}>重试</button>
          <button type="button" className="secondary-action" onClick={() => window.location.reload()}>重新加载页面</button>
        </div>
        <p className="scene-error-hint">
          常见原因：WebGL2 不可用、GLB 资源加载失败或场景数据不完整。制作链会保留失败截图和日志，便于继续修复。
        </p>
      </section>
    );
  }
}
