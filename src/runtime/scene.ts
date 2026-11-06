export type SceneStatus = 'idle' | 'loading' | 'ready' | 'error' | 'disposed';

export class SceneLifecycle {
  private _status: SceneStatus = 'idle';
  private _error: string | null = null;
  get status(): SceneStatus { return this._status; }
  get error(): string | null { return this._error; }
  async load(loader: () => Promise<void> | void): Promise<void> {
    if (this._status === 'disposed') throw new Error('Scene has been disposed');
    this._status = 'loading'; this._error = null;
    try { await loader(); this._status = 'ready'; }
    catch (error) { this._status = 'error'; this._error = error instanceof Error ? error.message : String(error); throw error; }
  }
  update(step: () => void): void {
    if (this._status === 'disposed') throw new Error('Scene has been disposed');
    if (this._status !== 'ready') throw new Error(`Scene is not ready: ${this._status}`);
    step();
  }
  dispose(): void { this._status = 'disposed'; this._error = null; }
}
