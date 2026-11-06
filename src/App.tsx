import { useMemo, useState } from 'react';
import { calculateRheostat, type RheostatConnection } from './domain/rheostat';
import './styles.css';

const connections: RheostatConnection[] = ['A+C', 'A+D', 'B+C', 'B+D', 'A+B', 'C+D'];

export function App() {
  const [connection, setConnection] = useState<RheostatConnection>('A+C');
  const [sliderP, setSliderP] = useState(0.5);
  const result = useMemo(() => calculateRheostat(connection, sliderP, 20), [connection, sliderP]);
  return <main className="shell">
    <section className="hero">
      <div><p className="eyebrow">PhysicsVizLab · T00 基线</p><h1>物理可视化实验室</h1><p className="lede">当前是可运行的工程基座。变阻器计算来自唯一的纯函数状态，真实 3D 资产将在 G1/G2 阶段接入。</p></div>
      <span className="status" data-testid="runtime-status">2D baseline · READY</span>
    </section>
    <section className="card" aria-labelledby="rheostat-title">
      <div className="card-head"><div><p className="eyebrow">Hello Scene</p><h2 id="rheostat-title">滑动变阻器物理核心预览</h2></div><span className="badge">S2 · 理想均匀模型</span></div>
      <div className="model-panel"><div className="coil" aria-label="2D placeholder coil"><div className="active" style={{ width: `${result.activeSegment === 'NONE' ? 0 : result.activeSegment === 'AB' ? 100 : result.activeSegment === 'AP' ? sliderP * 100 : (1 - sliderP) * 100}%`, left: result.activeSegment === 'BP' ? `${sliderP * 100}%` : 0 }} /></div><p className="placeholder">2D 占位画面 · 不代表 G1/G2 真 3D 验收</p></div>
      <div className="controls"><label>接法<select value={connection} onChange={e => setConnection(e.target.value as RheostatConnection)}>{connections.map(item => <option key={item}>{item}</option>)}</select></label><label>滑片位置 <output>{sliderP.toFixed(2)}</output><input aria-label="滑片位置" type="range" min="0" max="1" step="0.01" value={sliderP} onChange={e => setSliderP(Number(e.target.value))} /></label><button onClick={() => setSliderP(0.5)}>重置滑片</button></div>
      <dl className="facts"><div><dt>有效段</dt><dd>{result.activeSegment}</dd></div><div><dt>示例阻值</dt><dd>{result.effectiveResistanceOhm.toFixed(2)} Ω</dd></div><div><dt>右移效果</dt><dd>{result.rightwardEffect}</dd></div></dl>
    </section>
  </main>;
}
