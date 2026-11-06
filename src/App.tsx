import { useCallback, useMemo, useState } from 'react';
import { calculateRheostat, type RheostatConnection } from './domain/rheostat';
import { HelixCanvas } from './render/HelixCanvas';
import { JouleCanvas } from './render/JouleCanvas';
import './styles.css';

const connections: RheostatConnection[] = ['A+C', 'A+D', 'B+C', 'B+D', 'A+B', 'C+D'];

export function App() {
  const [connection, setConnection] = useState<RheostatConnection>('A+C');
  const [sliderP, setSliderP] = useState(0.5);
  const [sceneId, setSceneId] = useState<'rheostat' | 'joule'>('rheostat');
  const [jouleTime, setJouleTime] = useState(3);
  const [renderStatus, setRenderStatus] = useState('WebGL2 CHECKING');
  const result = useMemo(() => calculateRheostat(connection, sliderP, 20), [connection, sliderP]);
  const handleRenderStatus = useCallback((status: string) => setRenderStatus(status), []);
  return <main className="shell">
    <section className="hero">
      <div><p className="eyebrow">PhysicsVizLab · T00 基线</p><h1>物理可视化实验室</h1><p className="lede">当前是可运行的工程基座。变阻器计算来自唯一的纯函数状态，真实 3D 资产将在 G1/G2 阶段接入。</p></div>
      <span className="status" data-testid="runtime-status">2D baseline · READY</span>
    </section>
    <section className="card" aria-labelledby="rheostat-title">
      <div className="card-head"><div><p className="eyebrow">Hello Scene</p><h2 id="rheostat-title">{sceneId === 'rheostat' ? '滑动变阻器物理核心预览' : '焦耳热确定性二维预览'}</h2></div><label className="scene-select">场景<select aria-label="场景" value={sceneId} onChange={e => setSceneId(e.target.value as 'rheostat' | 'joule')}><option value="rheostat">滑动变阻器 · WebGL 样机</option><option value="joule">焦耳热 · Canvas 2D</option></select></label></div>
      {sceneId === 'rheostat' ? <><div className="model-panel"><HelixCanvas sliderP={sliderP} activeSegment={result.activeSegment} onStatus={handleRenderStatus} /><p className="placeholder">程序化螺旋样机 · 不是 Blender G1 资产</p></div><div className="controls"><label>接法<select value={connection} onChange={e => setConnection(e.target.value as RheostatConnection)}>{connections.map(item => <option key={item}>{item}</option>)}</select></label><label>滑片位置 <output>{sliderP.toFixed(2)}</output><input aria-label="滑片位置" type="range" min="0" max="1" step="0.01" value={sliderP} onChange={e => setSliderP(Number(e.target.value))} /></label><button onClick={() => setSliderP(0.5)}>重置滑片</button></div><dl className="facts"><div><dt>有效段</dt><dd>{result.activeSegment}</dd></div><div><dt>示例阻值</dt><dd>{result.effectiveResistanceOhm.toFixed(2)} Ω</dd></div><div><dt>右移效果</dt><dd>{result.rightwardEffect}</dd></div><div><dt>渲染状态</dt><dd data-testid="render-status">{renderStatus}</dd></div></dl></> : <><div className="model-panel"><JouleCanvas timeSeconds={jouleTime} /></div><div className="controls"><label>教学时间 <output>{jouleTime.toFixed(1)} s</output><input aria-label="教学时间" type="range" min="0" max="12" step="0.1" value={jouleTime} onChange={e => setJouleTime(Number(e.target.value))} /></label><button onClick={() => setJouleTime(0)}>重置时间</button></div><dl className="facts"><div><dt>模型</dt><dd>Q = I²Rt</dd></div><div><dt>时间轴</dt><dd>{jouleTime.toFixed(1)} s</dd></div><div><dt>随机种子</dt><dd>42</dd></div><div><dt>状态</dt><dd>确定性</dd></div></dl></>}
    </section>
  </main>;
}
