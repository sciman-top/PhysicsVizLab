import { Formula, Frac, Op, Sqrt, Sym, Unit, Var } from '../../ui/PhysMath';

export type ConvexLensLabTabId = 'mode-a' | 'mode-b' | 'eye-view' | 'eye-single';

export const CONVEX_LENS_NOTES_TITLES: Record<ConvexLensLabTabId, string> = {
  'mode-a': '凸透镜成像 · 原理与动画导学',
  'eye-single': '眼睛与眼镜 · 原理与动画导学',
  'eye-view': '眼观实像 · 二次成像与视觉错觉导学',
  'mode-b': '立体物的像 · 像点轨迹与三维变形导学',
};

export function ConvexLensNotesContent({ activeTab }: { activeTab: ConvexLensLabTabId }) {
  switch (activeTab) {
    case 'mode-a':
      return <ModeANotes />;
    case 'eye-single':
      return <EyeSingleNotes />;
    case 'eye-view':
      return <EyeViewNotes />;
    case 'mode-b':
      return <ModeBNotes />;
  }
}

function ModeANotes() {
  return (
    <>
      <div className="standalone-note-block">
        <h3>核心规律与成像公式</h3>
        <ul>
          <li>
            <strong>会聚作用与公式</strong>：凸透镜使光线向主光轴偏折（只有平行于主光轴的光线才汇聚于焦点{' '}
            <Formula><Var>F</Var></Formula>）。成像遵循薄透镜公式{' '}
            <Formula>
              <Frac num="1" den={<Var>u</Var>} />
              <Op>+</Op>
              <Frac num="1" den={<Var>v</Var>} />
              <Op>=</Op>
              <Frac num="1" den={<Var>f</Var>} />
            </Formula>{' '}
            与横向放大率{' '}
            <Formula>
              <Var>m</Var>
              <Op>=</Op>
              <Op>−</Op>
              <Frac num={<Var>v</Var>} den={<Var>u</Var>} />
            </Formula>
            （实像 <Formula><Var>v</Var><Op>&gt;</Op>0</Formula>、<Formula><Var>m</Var><Op>&lt;</Op>0</Formula> 为倒立；虚像 <Formula><Var>v</Var><Op>&lt;</Op>0</Formula>、<Formula><Var>m</Var><Op>&gt;</Op>0</Formula> 为正立）。
          </li>
          <li>
            <strong>五段规律口诀</strong>：<strong>一焦分虚实，二焦分大小；成实像时物近像远像变大，成虚像时物近像近像变小</strong>。
            <br />
            <Formula><Var>u</Var><Op>&gt;</Op>2<Var>f</Var></Formula> 倒立缩小实像（照相机，<Formula><Var>f</Var><Op>&lt;</Op><Var>v</Var><Op>&lt;</Op>2<Var>f</Var></Formula>）；
            <Formula><Var>u</Var><Op>=</Op>2<Var>f</Var></Formula> 倒立等大实像（<Formula><Var>v</Var><Op>=</Op>2<Var>f</Var></Formula>）；
            <Formula><Var>f</Var><Op>&lt;</Op><Var>u</Var><Op>&lt;</Op>2<Var>f</Var></Formula> 倒立放大实像（投影仪，<Formula><Var>v</Var><Op>&gt;</Op>2<Var>f</Var></Formula>）；
            <Formula><Var>u</Var><Op>=</Op><Var>f</Var></Formula> 平行光不成像；
            <Formula><Var>u</Var><Op>&lt;</Op><Var>f</Var></Formula> 正立放大虚像（放大镜，光屏接不到）。
          </li>
          <li>
            <strong>光路可逆</strong>：物与光屏间距大于 <Formula>4<Var>f</Var></Formula> 且不动时，透镜有两个清晰成像位置——互换物距{' '}
            <Formula><Var>u</Var></Formula> 与像距 <Formula><Var>v</Var></Formula>，恰好一放大、一缩小共轭成对。
          </li>
        </ul>
      </div>

      <div className="standalone-note-block">
        <h3>遮挡透镜与黑影问题（破除常见误区）</h3>
        <ul>
          <li>
            <strong>完整还是残缺，只看“哪些物点的光线被全部挡住”</strong>：同一发光点射向透镜的无数条光线会聚于同一像点。挡板<strong>紧贴透镜</strong>遮住一半时，每个发光点仍有光线从未遮挡处穿过，因此<strong>像依然完整，只是通光量减半、整体变暗</strong>。
          </li>
          <li>
            <strong>挡板离镜，就能成残缺像</strong>：将挡板向光源移开后，透镜边缘与挡板边缘围出<strong>成像盲区</strong>——落入盲区的物点光线全被截断，光屏上便出现<strong>残缺像</strong>（虚像亦然，并非全挡透镜才不成像）。
          </li>
          <li>
            <strong>为何挡板 / “1字屏”能成锐利黑影？</strong>：宽幅背光下，掠过遮挡物（如手指、挡板、“1字屏”）边缘的光线沿各个方向射向透镜，等效于在边缘形成一圈发光点并重新会聚成像。因此这不是模糊影子，而是轮廓分明的<strong>剪影实像</strong>（<Formula><Var sub="遮">u</Var><Op>&gt;</Op><Var>f</Var></Formula>，倒立，如 <Formula>2<Var>f</Var><Op>→</Op>2<Var>f</Var></Formula> 等大、<Formula>1.5<Var>f</Var><Op>→</Op>3<Var>f</Var></Formula> 放大 2 倍）或<strong>剪影虚像</strong>（<Formula><Var sub="遮">u</Var><Op>&lt;</Op><Var>f</Var></Formula>，正立放大，撤屏后从透镜右侧可见）。
          </li>
          <li>
            <strong>本影、右侧软阴影与平行光对比</strong>：红色暗区是光线完全照不到的<strong>本影</strong>，剪影实像面是本影内半影为零的唯一清晰截面。若“1字屏”移至透镜右侧（如 <Formula><Var>x</Var><Op>=</Op><Op>+</Op><Var>f</Var></Formula>），宽幅背光使半影远大于笔画宽，字形糊成软阴影；若改用<strong>平行光</strong>，边缘处仅有一条光线无法重新会聚成像，只投射几何阴影，倍率随屏距 <Formula><Var sub="s">x</Var></Formula> 线性变化{' '}
            <Formula>
              <Var>M</Var>
              <Op>=</Op>
              1
              <Op>−</Op>
              <Frac num={<Var sub="s">x</Var>} den={<Var>f</Var>} />
            </Formula>
            （屏在焦点 <Formula><Var>f</Var></Formula> 处缩成一点，过焦点后倒置放大）。
          </li>
        </ul>
      </div>

      <div className="standalone-note-block">
        <h3>结合动画这样理解</h3>
        <ul>
          <li>
            <strong>看光路成因</strong>：在底栏直选「点光源 / 蜡烛 / F灯」与「二线 / 三线 / 五线 / 光锥」（再点当前线型可隐藏）或点「光线动画」，直接拖动物体跨过{' '}
            <Formula>2<Var>F</Var></Formula> 与 <Formula><Var>F</Var></Formula>，对照左上角实时规律与放大率。
          </li>
          <li>
            <strong>验清晰度与三心同高</strong>：在底栏「光屏」菜单切换黑屏、白屏或磨砂屏，拖动光屏感受“锐利是实像、模糊是离焦”；选「蜡烛」可在「其它」调「蜡烛燃短」（烛焰下移→倒立实像上移）或点左下角「移动火焰的发光点」，再点「等高对齐」理解“三心同高”。
          </li>
          <li>
            <strong>探光路可逆与遮挡黑影</strong>：点顶栏「物屏互换」上下双联对比 <Formula>(<Var>u</Var>, <Var>v</Var>)</Formula> 与{' '}
            <Formula>(<Var>v</Var>, <Var>u</Var>)</Formula>；打开「遮挡 → 挡板」先紧贴透镜看完整变暗，再拖向光源观察「成像盲区」与「本影区域」；开启「空中剪影」观察剪影实像与剪影虚像；选「1字屏」交替点底栏「对焦实像 / 追踪实像」与顶栏「对焦剪影 / 追踪剪影」对照两个像面，再拖到透镜右侧对比软阴影。
          </li>
        </ul>
      </div>

      <div className="standalone-note-block standalone-note-boundary">
        <h3>模型与科学边界</h3>
        <ul>
          <li>
            凸透镜处于空气中（<Formula><Var>n</Var><Op>=</Op><Var>n′</Var><Op>=</Op>1</Formula>），折射严格发生在理想薄透镜平面（默认{' '}
            <Formula><Var>x</Var><Op>=</Op>0</Formula>），3D 玻璃壳仅作外观呈现；光屏用反向孔径几何采样模拟相对照度，不含波动衍射艾里斑，亮度经有界色调映射以保证大屏可读。
          </li>
          <li>
            开启底栏「空中像」时的悬浮实像仅为空间位置示意，真实教室空气中侧视不可见，须由光屏漫反射或从像后正对光束观察；本模式聚焦主折射规律，不计玻璃表面的微弱反射副像。
          </li>
        </ul>
      </div>
    </>
  );
}

function EyeSingleNotes() {
  return (
    <>
      <div className="standalone-note-block">
        <h3>眼球成像与晶状体变焦</h3>
        <ul>
          <li>
            <strong>眼球就像自动变焦照相机</strong>：角膜与晶状体合起来相当于<strong>焦距可变的凸透镜</strong>，瞳孔相当于光圈，<strong>视网膜</strong>相当于位置固定的<strong>光屏</strong>。物体在视网膜上成<strong>倒立、缩小的实像</strong>，经视神经传入大脑还原为正立视觉。
          </li>
          <li>
            <strong>看远看近如何调焦？</strong>：视网膜位置固定，靠<strong>睫状体调节晶状体厚薄</strong>变焦——<strong>看远物</strong>时睫状体放松，晶状体变薄、焦距最长，平行光恰好聚在视网膜上；<strong>看近物</strong>时睫状体收缩，晶状体变厚、焦距变短，把落在视网膜后的像重新拉回视网膜。
          </li>
          <li>
            <strong>望远镜延伸（开普勒式）</strong>：物镜（<Formula><Var>u</Var><Op>&gt;</Op>2<Var>f</Var></Formula>，如照相机）先成倒立缩小实像，目镜（<Formula><Var>u</Var><Op>&lt;</Op><Var>f</Var></Formula>，如放大镜）再将其放大成正立虚像，从而增大物体对人眼的视角。
          </li>
        </ul>
      </div>

      <div className="standalone-note-block">
        <h3>近视眼、远视眼与老花眼的成因与矫正</h3>
        <ul>
          <li>
            <strong>近视眼（像落在视网膜前）</strong>：眼轴过长（<Formula><Sym>Δ</Sym><Var>L</Var><Op>&gt;</Op>0</Formula>）或晶状体过厚、折光太强，远处物体的像提前聚在<strong>视网膜前方</strong>。需戴<strong>凹透镜</strong>先发散光线，把像推回视网膜。
          </li>
          <li>
            <strong>远视眼（像落在视网膜后）</strong>：眼轴过短（<Formula><Sym>Δ</Sym><Var>L</Var><Op>&lt;</Op>0</Formula>）或晶状体过薄、折光偏弱，看远看近时像都易落在<strong>视网膜后方</strong>（看近尤为吃力）。需戴<strong>凸透镜</strong>先会聚光线，把像拉回视网膜。
          </li>
          <li>
            <strong>老花眼（看远清楚、看近调节不足）</strong>：眼轴长度正常（<Formula><Sym>Δ</Sym><Var>L</Var><Op>=</Op>0</Formula>），但随年龄增长晶状体硬化、看近时变厚不够，近物像落在视网膜后方。看远通常无需戴镜，看近需戴<strong>凸透镜</strong>（老花镜）。
          </li>
          <li>
            <strong>镜片度数与焦距</strong>：光焦度 <Formula><Var>Φ</Var><Op>=</Op><Frac num="1" den={<Var>f</Var>} /></Formula>（<Formula><Var>f</Var></Formula> 用 <Unit>m</Unit>，单位 <Unit>D</Unit>），日常“度数”为 <Formula>100<Op>/</Op>|<Var>f</Var>|</Formula>（<Formula><Var>f</Var></Formula> 用 <Unit>m</Unit>）或 <Formula>10000<Op>/</Op>|<Var>f</Var>|</Formula>（<Formula><Var>f</Var></Formula> 用 <Unit>cm</Unit>）。例如 <Formula><Var>f</Var><Op>=</Op><Op>−</Op>20<Unit>cm</Unit></Formula> 对应近视 500 度（凹透镜），<Formula><Var>f</Var><Op>=</Op><Op>+</Op>20<Unit>cm</Unit></Formula> 对应远视/老花 +500 度（凸透镜）。
          </li>
        </ul>
      </div>

      <div className="standalone-note-block">
        <h3>结合动画这样理解</h3>
        <ul>
          <li>
            <strong>体验全自动晶状体变焦</strong>：所有眼型默认开启真实生理自动调节。在「正常眼」下切换「看远∞ / 看近25」或拖动「物距」，观察晶状体自动变厚/变薄如何把焦点稳稳钉在视网膜上。
          </li>
          <li>
            <strong>拖眼轴看代偿与超限</strong>：在「正常眼」下拖动「眼轴 ΔL」，会看到晶状体在生理调节范围内自动代偿；一旦眼轴过长或过短超出调节极限，像点便脱离视网膜落到前方（近视）或后方（远视）。
          </li>
          <li>
            <strong>对比三种屈光状态与精准配镜</strong>：依次点击「近视眼」「远视眼」「老花眼」，观察即使晶状体已自动调到极限，像点仍明显偏离视网膜；再点「凹透镜」「凸透镜」或一键「精准配镜」，看晶状体放松与焦点回落视网膜的联动。
          </li>
        </ul>
      </div>

      <div className="standalone-note-block standalone-note-boundary">
        <h3>模型与科学边界</h3>
        <ul>
          <li>
            采用非对称介质<strong>约化眼 2×2 ABCD 矩阵</strong>（空气 <Formula><Var>n</Var><Op>=</Op>1</Formula> 到玻璃体 <Formula><Var>n′</Var><Op>=</Op>1.336</Formula>，放松焦距 <Formula><Var sub="max">f</Var><Op>=</Op>1.70<Unit>cm</Unit></Formula>）；为照顾教室后排可读性，3D 剖面眼球几何放大显示，但眼内像距与视网膜距之比{' '}
            <Formula><Frac num={<Var sub="e">v′</Var>} den={<Var sub="retina">v′</Var>} /></Formula> 严格由真实光学方程驱动。
          </li>
          <li>
            各眼型均按真实生理调节范围自动调焦（青年正常眼/近视眼 <Formula>10<Unit>D</Unit></Formula>、近点 <Formula>10<Unit>cm</Unit></Formula>、<Formula><Var>f</Var><Op>∈</Op>[1.45, 1.70]<Unit>cm</Unit></Formula>；40 岁成人远视眼约 <Formula>5.3<Unit>D</Unit></Formula>、<Formula><Var>f</Var><Op>∈</Op>[1.56, 1.70]<Unit>cm</Unit></Formula>；68 岁高龄老花眼约 <Formula>0.35<Unit>D</Unit></Formula>、<Formula><Var>f</Var><Op>∈</Op>[1.69, 1.70]<Unit>cm</Unit></Formula>），精准配镜已计入镜眼距 <Formula><Var sub="gH">d</Var><Op>≈</Op>1.63<Unit>cm</Unit></Formula>；模型简化瞳孔与眼主平面重合，不含非球面角膜与梯度折射率晶状体。
          </li>
        </ul>
      </div>
    </>
  );
}

function EyeViewNotes() {
  return (
    <>
      <div className="standalone-note-block">
        <h3>二次成像：为何不宜“直接用眼睛看实像”？</h3>
        <ul>
          <li>
            <strong>核心原因</strong>：实像应先用光屏承接再观察。若撤去光屏直接透过凸透镜看实像，<strong>眼睛本身也是一个凸透镜</strong>，会把凸透镜成的实像 <Formula><Var>S′</Var></Formula> 当作“物”进行<strong>二次成像</strong>，在视网膜上成实像 <Formula><Var>S′′</Var></Formula>、再经大脑上下颠倒为视觉——眼位不同，竟会出现“倒立、看不见、正立”各种错觉！
          </li>
          <li>
            <strong>① 眼在 <Formula><Var>S′</Var></Formula> 后方大于近点（<Formula><Op>&gt;</Op>10<Unit>cm</Unit></Formula>）</strong>：视网膜成正立实像 → 大脑颠倒后看到<strong>清晰倒立像</strong>。
          </li>
          <li>
            <strong>② 眼在 <Formula><Var>S′</Var></Formula> 后方近点内（<Formula><Op>&lt;</Op>10<Unit>cm</Unit></Formula>）</strong>：超出晶状体变焦极限，像落视网膜后 → <strong>模糊倒立</strong>（小于眼焦距时甚至无法在眼内成实像）。
          </li>
          <li>
            <strong>③ 眼恰好位于 <Formula><Var>S′</Var></Formula> 处</strong>：对人眼物距 <Formula><Var sub="e">u</Var><Op>=</Op>0</Formula>、像距 <Formula><Var sub="e">v</Var><Op>=</Op>0</Formula>，光线在晶状体交汇后直接发散铺满视网膜 → <strong>看不见像</strong>（注意：此时物体并<strong>不在</strong>凸透镜焦点上！）。
          </li>
          <li>
            <strong>④ 眼在 <Formula><Var>S′</Var></Formula> 前方（透镜与 <Formula><Var>S′</Var></Formula> 之间）</strong>：会聚光束尚未相交即入眼，<Formula><Var>S′</Var></Formula> 成为人眼的<strong>虚物（<Formula><Var sub="e">u</Var><Op>&lt;</Op>0</Formula>）</strong>，视网膜成<strong>倒立缩小实像</strong> → 大脑颠倒后竟看到<strong>“正立”的像</strong>！
          </li>
        </ul>
      </div>

      <div className="standalone-note-block">
        <h3>虚物为何模糊？三种变清方法与“老花镜恒正立”</h3>
        <ul>
          <li>
            <strong>虚物像总落视网膜前（类似近视眼）</strong>：由虚物公式{' '}
            <Formula>
              <Frac num="1" den={<><Op>−</Op>|<Var sub="e">u</Var>|</>} />
              <Op>+</Op>
              <Frac num="1" den={<Var sub="e">v</Var>} />
              <Op>=</Op>
              <Frac num="1" den={<Var sub="e">f</Var>} />
            </Formula>{' '}
            得{' '}
            <Formula>
              <Var sub="e">v</Var>
              <Op>=</Op>
              <Frac num={<>|<Var sub="e">u</Var>|<Var sub="e">f</Var></>} den={<>|<Var sub="e">u</Var>|<Op>+</Op><Var sub="e">f</Var></>} />
              <Op>&lt;</Op>
              <Var sub="e">f</Var>
            </Formula>
            （约化眼内 <Formula><Var sub="e">v′</Var><Op>&lt;</Op><Var>n′</Var><Var sub="e">f</Var><Op>=</Op><Var sub="retina">v′</Var></Formula>；它与焦内成虚像 <Formula><Frac num="1" den={<Var>u</Var>} /><Op>+</Op><Frac num="1" den={<><Op>−</Op><Var>v</Var></>} /><Op>=</Op><Frac num="1" den={<Var>f</Var>} /></Formula> 互为光路可逆的共轭反函数）。因视网膜位置固定，像 <Formula><Var>S′′</Var></Formula> 总在视网膜前，所以通常“看得见正立像，但偏模糊”。
          </li>
          <li>
            <strong>三种让“像前正立像”变清晰的办法</strong>：
            ① <strong>拉远眼到虚物 <Formula><Var>S′</Var></Formula> 的距离</strong>（物放焦点稍外、眼贴近透镜），使 <Formula><Var sub="e">v</Var></Formula> 逼近视网膜；
            ② <strong>物放焦点处（<Formula><Var>u</Var><Op>=</Op><Var>f</Var></Formula>）</strong>，出射平行光（相当于无限远处的像）入眼后恰好清晰聚在视网膜上，反而看到<strong>非常清晰的正立放大像</strong>；
            ③ 戴上合适度数的<strong>凹透镜（近视镜）</strong>，像矫正近视眼一样把视网膜前的像推回视网膜！
          </li>
          <li>
            <strong>眼在透镜一倍焦距内，永远看到正立像</strong>：实像总在透镜后方 <Formula><Var>v</Var><Op>&gt;</Op><Var>f</Var></Formula> 处，眼距透镜小于 <Formula><Var>f</Var></Formula> 时必然位于实像前方（<Formula><Var>S′</Var></Formula> 恒为虚物），因此无论物体多远都是正立像——这正是<strong>老花镜</strong>（凸透镜）戴在眼前看世界始终正立的原因。
          </li>
        </ul>
      </div>

      <div className="standalone-note-block">
        <h3>结合动画这样理解</h3>
        <ul>
          <li>
            <strong>拖眼或拖物，亲眼见证翻转</strong>：保持默认「物距 20 cm」，在 3D 舞台把人眼从远处拖近透镜（或固定眼睛在 <Formula>30<Unit>cm</Unit></Formula> 处、把物体从焦内向外拖），盯住右上角「裸眼基准（25 cm）/ 视网膜 / 大脑视觉」三连窗，看清“清晰倒立 → 模糊倒立 → 看不见 → 模糊正立”的全过程。
          </li>
          <li>
            <strong>一键复现经典情景</strong>：打开底栏右端「典型情景」，依次体验「像前看实像（模糊正立）」「像前戴凹镜（清晰正立）」「贴镜看远实像（较清正立）」「物在焦点（平行光正立）」与「眼在焦内看实像（恒正立）」。
          </li>
          <li>
            <strong>给虚物“配近视镜”</strong>：在「像前看实像（模糊正立）」下点「凹透镜」或「精准配镜」，看凹透镜让会聚光略微发散后，视网膜上的倒立像如何瞬间变清晰。
          </li>
        </ul>
      </div>

      <div className="standalone-note-block standalone-note-boundary">
        <h3>模型与科学边界</h3>
        <ul>
          <li>
            由空气理想薄透镜与约化眼 ABCD 系统级联实算；右上角三连窗的像大小严格遵循近轴视角放大率{' '}
            <Formula><Var sub="θ">M</Var><Op>=</Op><Frac num={<Var sub="eye">θ</Var>} den={<Var sub="25">θ</Var>} /></Formula>（以 <Formula>25<Unit>cm</Unit></Formula> 裸眼视角为 <Formula>1.00×</Formula> 基准）。
          </li>
          <li>
            视网膜与大脑窗的模糊程度按弥散圆半径单调映射以直观呈现清晰度变化，不含波动衍射与复杂生理景深；约化眼调节近点取 <Formula>10<Unit>cm</Unit></Formula>。
          </li>
        </ul>
      </div>
    </>
  );
}

function ModeBNotes() {
  return (
    <>
      <div className="standalone-note-block">
        <h3>立体成像为何会变形？</h3>
        <ul>
          <li>
            <strong>打破“等比缩放”直觉</strong>：以透镜光心为原点，物点 <Formula>(<Var sub="1">x</Var>, <Var sub="1">y</Var>)</Formula>（<Formula><Var sub="1">x</Var><Op>&lt;</Op>0</Formula>）成像为{' '}
            <Formula>
              <Var sub="2">x</Var><Op>=</Op><Frac num={<><Var>f</Var><Var sub="1">x</Var></>} den={<><Var sub="1">x</Var><Op>+</Op><Var>f</Var></>} />
            </Formula>、
            <Formula>
              <Var sub="2">y</Var><Op>=</Op><Frac num={<><Var>f</Var><Var sub="1">y</Var></>} den={<><Var sub="1">x</Var><Op>+</Op><Var>f</Var></>} />
            </Formula>
            。横向（上下/左右）按 <Formula>|<Var>m</Var>|<Op>=</Op><Frac num={<Var>v</Var>} den={<Var>u</Var>} /></Formula> 缩放，而沿主光轴的<strong>轴向（纵深）放大率</strong>却是它的平方{' '}
            <Formula>|<Var sub="∥">m</Var>|<Op>=</Op><Var sup="2">m</Var></Formula>（玻璃体中为 <Formula><Var>n′</Var><Var sup="2">m</Var></Formula>）。
          </li>
          <li>
            <strong>远压扁、近拉长</strong>：横向缩小为 <Formula>0.1</Formula> 倍时，纵深会缩小为 <Formula>0.01</Formula> 倍——所以物体较远（<Formula>|<Var>m</Var>|<Op>&lt;</Op>1</Formula>）时像被剧烈<strong>压扁</strong>；逼近焦点（<Formula>|<Var>m</Var>|<Op>&gt;</Op>1</Formula>）时 <Formula><Var sup="2">m</Var></Formula> 暴涨，近焦端比远焦端放大得厉害得多，像被<strong>拉长歪斜</strong>。
          </li>
        </ul>
      </div>

      <div className="standalone-note-block">
        <h3>2D 像点轨迹与 3D 球面七态</h3>
        <ul>
          <li>
            <strong>直线仍成直线（截距不变、斜率改变）</strong>：竖直直线仍成竖直直线；斜线 <Formula><Var sub="1">y</Var><Op>=</Op><Var>k</Var><Var sub="1">x</Var><Op>+</Op><Var>b</Var></Formula> 成像为{' '}
            <Formula><Var sub="2">y</Var><Op>=</Op>(<Var>k</Var><Op>−</Op><Frac num={<Var>b</Var>} den={<Var>f</Var>} />)<Var sub="2">x</Var><Op>+</Op><Var>b</Var></Formula>（与 <Formula><Var>y</Var></Formula> 轴截距 <Formula><Var>b</Var></Formula> 相同，离轴越远斜率变化越大）。因此正方形会变成梯形，等边三角形会变成不等边三角形（“化曲为直”，曲线每一小段也遵循此规律）。
          </li>
          <li>
            <strong>圆变圆锥曲线与经典易错点</strong>：圆（或 3D 足球）成像后仍是圆锥曲线。特别留意：<strong>像的最高点并不是原圆最高点的像</strong>，而是原圆上<strong>更靠近焦点 <Formula><Var>F</Var></Formula></strong> 的物点——它离主光轴虽近一点，但因靠近焦点放大率更大，反而成了像的最高点！
          </li>
          <li>
            <strong>球面七态（足球从远到近靠近透镜）</strong>：依次演变 <strong>① 扁椭球 → ② 严格球面 → ③ 长椭球 → ④ 右抛物面 → ⑤ 双叶双曲面 → ⑥ 左抛物面 → ⑦ 焦内虚椭球</strong>。仅在 <Formula><Var>u</Var><Op>=</Op><Var>f</Var><Op>+</Op><Sqrt>(<Var>n′</Var><Var>f</Var>)<sup className="phys-sup">2</sup><Op>+</Op><Var sup="2">R</Var></Sqrt></Formula> 处横纵恰好相等呈严格球面；相切焦面时成抛物面，横跨焦面时裂成右实左虚的双叶双曲面。
          </li>
          <li>
            <strong>足球像压成“薄饼”，为何人眼仍觉得它是圆球？</strong>：人眼焦距极短（<Formula><Var>f</Var><Op>≈</Op>1.7<Unit>cm</Unit></Formula>），日常 <Formula><Var>u</Var><Op>≫</Op>2<Var>f</Var></Formula>，足球立体像已被压成极薄的<strong>“薄饼”</strong>；但足球不透明，人眼只接收其<strong>正表面</strong>反射光，在视网膜上投影仍接近圆形，再靠双眼视差与明暗阴影感知出立体球感。
          </li>
        </ul>
      </div>

      <div className="standalone-note-block">
        <h3>结合动画这样理解</h3>
        <ul>
          <li>
            <strong>先看 2D 像点轨迹</strong>：在「2D 光路图」下切换「圆 / 正方形 / 等边三角形」，点「▶ 播放」看像点逐点描出椭圆、抛物线、双曲线或斜边梯形，验证圆的最高像点对应更靠焦点的物点。
          </li>
          <li>
            <strong>切 3D 体验球面七态</strong>：点「2D 光路图 ⇄」切至「3D 立体像」，选「足球」并打开底栏右侧球面七态菜单，一键跳转对比从「扁椭球」到「双叶双曲面」的演变。
          </li>
          <li>
            <strong>对比正方体、圆锥与人眼</strong>：切「正方体」和「圆锥」感受近焦面放大更甚的棱台/截锥畸变；再点「人眼」切入约化眼自动变焦（<Formula><Var>f</Var><Op>≈</Op>1.45<Op>~</Op>1.70<Unit>cm</Unit></Formula>），观察微缩“薄饼”实像与右上角视网膜/大脑视觉窗。
          </li>
        </ul>
      </div>

      <div className="standalone-note-block standalone-note-boundary">
        <h3>模型与科学边界</h3>
        <ul>
          <li>
            保持 <Formula>1:1</Formula> 真实 <Unit>cm</Unit> 光具座比例尺，按理想薄透镜三维射影变换逐点映射；开启「人眼」（<Formula><Var>f</Var><Op>≤</Op>2.2<Unit>cm</Unit></Formula>）时自动切入玻璃体折射率 <Formula><Var>n′</Var><Op>=</Op>1.336</Formula>，不代表完整生理眼球。
          </li>
          <li>
            右上角视网膜放大窗按中心弥散圆作均匀散焦近似（“清晰度”百分比为感知映射），不代表逐深度三维景深或波动光学衍射成像。
          </li>
        </ul>
      </div>
    </>
  );
}

export function ThickLensNotesContent() {
  return (
    <>
      <div className="standalone-note-block">
        <h3>为什么真实厚透镜会出现像差？</h3>
        <ul>
          <li>
            <strong>突破“薄透镜 + 近轴 + 单色光”假设</strong>：初中薄透镜公式假设透镜极薄、光线紧贴主光轴（<Formula>sin<Var>θ</Var><Op>≈</Op><Var>θ</Var></Formula>）且为单色光。真实透镜有<strong>厚度</strong>和<strong>球面曲率</strong>，光线在前后球面严格遵守<strong>斯涅尔折射定律</strong>{' '}
            <Formula>
              <Var sub="1">n</Var>sin<Var sub="1">θ</Var>
              <Op>=</Op>
              <Var sub="2">n</Var>sin<Var sub="2">θ</Var>
            </Formula>
            。一旦口径变大、光线斜入射或使用白光，出射光线不再交于理想一点，这些偏离统称<strong>像差</strong>。
          </li>
          <li>
            <strong>快速分类记忆</strong>：前 5 种像差会让画面<strong>变模糊</strong>（其中<strong>球差、色差</strong>在主光轴上就会出现，<strong>彗差、像散、场曲</strong>在轴外斜入射时明显），唯独<strong>畸变</strong>不降低清晰度、只让几何形状弯曲。
          </li>
        </ul>
      </div>

      <div className="standalone-note-block">
        <h3>六大经典像差一览（5 种单色像差 + 色差）</h3>
        <ul>
          <li>
            <strong>球差</strong>：平行光中<strong>边缘光线</strong>偏折比中心更强，提前聚在近轴焦点<strong>前方</strong>，像点糊成圆斑（缩光圈、增大 <Formula>|<Var>R</Var>|</Formula> 或改用非球面可改善）。
          </li>
          <li>
            <strong>色差</strong>：玻璃存在色散——蓝紫光（F 线）折射率大于红光（C 线），导致<strong>蓝光焦距更短、红光焦距更长</strong>，像边缘泛出紫/红彩边（常用冕牌与火石玻璃胶合成<strong>消色差双合透镜</strong>）。
          </li>
          <li>
            <strong>彗差</strong>：斜入射的轴外平行光经不同环带折射后，像斑大小不一且中心偏移，叠加成<strong>彗星拖尾</strong>状不对称亮斑。
          </li>
          <li>
            <strong>像散</strong>：斜入射光束在互相垂直的<strong>子午面（T）</strong>与<strong>弧矢面（S）</strong>上聚焦位置不同，前后形成两条互相垂直的短焦线，中间是最小弥散圆。
          </li>
          <li>
            <strong>场曲</strong>：不同视场角的清晰像点不落在平面，而是弯成一张朝向透镜的<strong>匹兹伐曲面</strong>，导致中心清晰时边缘失焦。
          </li>
          <li>
            <strong>畸变</strong>：放大率随视场角变化导致网格弯曲——光阑<strong>前置</strong>时边缘放大率偏小，呈<strong>桶形畸变</strong>（四周外鼓）；光阑<strong>后置</strong>时边缘放大率偏大，呈<strong>枕形畸变</strong>（四角外拉）。
          </li>
        </ul>
      </div>

      <div className="standalone-note-block">
        <h3>结合动画这样理解</h3>
        <ul>
          <li>
            <strong>逐项拆解六类像差</strong>：依次点击顶栏「球差 / 色差 / 彗差 / 像散 / 场曲 / 畸变」，对照左上角实时追迹读数，看清各类像差的 3D 光路与像斑特征。
          </li>
          <li>
            <strong>对比三种光学材料</strong>：在「色差」与「球差」下切换 <code>N-BK7</code>（冕牌玻璃，低色散）、<code>N-SF11</code>（重火石玻璃，高折射率、强色散）与 <code>PMMA</code>（有机玻璃），直观感受色散强弱如何拉大红蓝焦点间距。
          </li>
          <li>
            <strong>调曲率与光阑位置</strong>：拖动「|R|」滑条体会球面越弯（<Formula>|<Var>R</Var>|</Formula> 越小）球差越重；在「畸变」下切换「前置（桶形）」与「后置（枕形）」，看光阑位置如何翻转网格弯曲方向。
          </li>
        </ul>
      </div>

      <div className="standalone-note-block standalone-note-boundary">
        <h3>模型与科学边界</h3>
        <ul>
          <li>
            基于真实双球面 3D 矢量 Snell 折射实时追迹，材料折射率与色散采用 SCHOTT <code>N-BK7</code> / <code>N-SF11</code> 与 <code>PMMA</code>（Sultanova 2009）实测参数（F 线 <Formula>486.1<Unit>nm</Unit></Formula>、d 线 <Formula>587.6<Unit>nm</Unit></Formula>、C 线 <Formula>656.3<Unit>nm</Unit></Formula>）。
          </li>
          <li>
            彗差预设固定采用平凸透镜基准以清晰呈现不对称彗尾；全模式均为严格几何光学追迹，不包含波动衍射（艾里斑）与镜面镀膜反射损耗。
          </li>
        </ul>
      </div>
    </>
  );
}
