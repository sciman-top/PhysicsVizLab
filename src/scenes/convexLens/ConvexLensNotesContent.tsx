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
            <strong>会聚作用与高斯公式</strong>：凸透镜使光线向主光轴偏折（平行于主光轴的光线才汇聚于焦点{' '}
            <Formula><Var>F</Var></Formula>）。主光路与光屏严格遵循薄透镜公式{' '}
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
            。
          </li>
          <li>
            <strong>五段成像规律</strong>（口诀：<strong>一焦分虚实，二焦分大小；物近像远像变大，实像倒立异侧、虚像正立同侧</strong>）：
            <Formula><Var>u</Var><Op>&gt;</Op>2<Var>f</Var></Formula> 成倒立缩小实像（照相机，
            <Formula><Var>f</Var><Op>&lt;</Op><Var>v</Var><Op>&lt;</Op>2<Var>f</Var></Formula>）；
            <Formula><Var>u</Var><Op>=</Op>2<Var>f</Var></Formula> 成倒立等大实像（
            <Formula><Var>v</Var><Op>=</Op>2<Var>f</Var></Formula>）；
            <Formula><Var>f</Var><Op>&lt;</Op><Var>u</Var><Op>&lt;</Op>2<Var>f</Var></Formula> 成倒立放大实像（投影仪，
            <Formula><Var>v</Var><Op>&gt;</Op>2<Var>f</Var></Formula>）；
            <Formula><Var>u</Var><Op>=</Op><Var>f</Var></Formula> 出射平行光不成像；
            <Formula><Var>u</Var><Op>&lt;</Op><Var>f</Var></Formula> 成正立放大虚像（放大镜，光屏不可承接）。
          </li>
          <li>
            <strong>光路可逆</strong>：物与光屏间距大于 <Formula>4<Var>f</Var></Formula> 且不动时，互换物距{' '}
            <Formula><Var>u</Var></Formula> 与像距 <Formula><Var>v</Var></Formula>{' '}
            仍可在光屏上成清晰实像（一放大、一缩小共轭成对）。
          </li>
        </ul>
      </div>

      <div className="standalone-note-block">
        <h3>遮挡透镜与黑影问题（破除常见误区）</h3>
        <ul>
          <li>
            <strong>紧贴透镜半遮挡</strong>：同一发光点射向透镜的无数条光线折射后会聚于同一像点。挡板紧贴透镜遮住上半部分时，其余孔径仍使每个发光点完整成像，因此<strong>像依然完整，只是通光量减半、整体变暗</strong>。
          </li>
          <li>
            <strong>离开透镜可成残缺像</strong>：能否成完整像，关键在于<strong>哪些发光点的入射光线被全部挡住</strong>。把挡板从透镜向光源移开后，两条边界线围成<strong>盲区</strong>，落入盲区的物点光线全被截断，光屏上便出现<strong>残缺像</strong>（虚像亦然）。
          </li>
          <li>
            <strong>本影与剪影实像 / 剪影虚像（挡板 / 1字屏）</strong>：不透明遮挡物在背光照明下经凸透镜成像，本质是遮挡物的<strong>剪影实像</strong>（<Formula><Var sub="遮">u</Var><Op>&gt;</Op><Var>f</Var></Formula>，倒立，可用光屏承接）或<strong>剪影虚像</strong>（<Formula><Var sub="遮">u</Var><Op>&lt;</Op><Var>f</Var></Formula>，正立放大，撤去光屏后从透镜右侧透过镜片可见）；而红色三维暗区是光线完全到不了的<strong>本影</strong>，剪影实像所在平面只是本影区内半影为零的唯一清晰截面。用宽幅背光照明位于{' '}
            <Formula>2<Var>f</Var></Formula> 处的“1”字屏时，在{' '}
            <Formula>2<Var>f</Var></Formula> 光屏处成<strong>等大、轮廓锐利分明的倒立剪影实像</strong>（若将“1”字屏移近至{' '}
            <Formula>1.5<Var>f</Var></Formula>，则在 <Formula>3<Var>f</Var></Formula> 处成 2 倍放大倒立剪影实像）；若把“1”字屏移到透镜右侧焦点{' '}
            <Formula><Var>f</Var></Formula> 处，宽幅背光充满大口径透镜，几何半影宽远大于笔画宽，字形被糊开而只见板面软阴影；若改用<strong>平行光</strong>照明，掠过边缘仅有一条水平光线，无法成像，只投射几何阴影，阴影倍率随屏距线性变化{' '}
            <Formula>
              <Var>M</Var>
              <Op>=</Op>
              1
              <Op>−</Op>
              <Frac num={<Var sub="s">x</Var>} den={<Var>f</Var>} />
            </Formula>
            。
          </li>
        </ul>
      </div>

      <div className="standalone-note-block">
        <h3>结合动画这样理解</h3>
        <ul>
          <li>
            <strong>看光路成因</strong>：在底栏直选「蜡烛 / F灯 / 点光源」与「二线 / 三线 / 五线 / 光锥」（再次点击当前线型可关闭光线）或点击「光线动画」，直接在舞台拖动物体连续跨过{' '}
            <Formula>2<Var>F</Var></Formula> 与 <Formula><Var>F</Var></Formula>，实时观察左上角成像规律与放大率变化。
          </li>
          <li>
            <strong>验实像清晰度与共轴对齐</strong>：在底栏「光屏」菜单装上黑屏、白屏或磨砂屏，左右拖动光屏体会“线条锐利分明才是实像，模糊渐进是离焦弥散圆”；选「蜡烛」后可在底栏「其它」菜单调节「蜡烛燃短」，或点左下角「移动火焰的发光点」追踪烛焰局部光路，观察像向上偏移并点底栏「等高对齐」理解“三心同高”。
          </li>
          <li>
            <strong>探光路可逆与遮挡盲区</strong>：点顶栏「物屏互换」上下双联对比 <Formula>(<Var>u</Var>, <Var>v</Var>)</Formula> 与{' '}
            <Formula>(<Var>v</Var>, <Var>u</Var>)</Formula>；在顶栏打开「遮挡 → 挡板」先紧贴透镜看完整变暗，再拖向光源观察「成像盲区」与「本影」；开启顶栏「空中剪影」可分别观察 <Formula><Var sub="遮">u</Var><Op>&gt;</Op><Var>f</Var></Formula> 时的<strong>剪影实像</strong>与 <Formula><Var sub="遮">u</Var><Op>&lt;</Op><Var>f</Var></Formula> 时的<strong>剪影虚像</strong>（撤去光屏从透镜右侧即可透过镜片观察）；选「1字屏」后可交替点击底栏「对焦实像」与顶栏「对焦剪影」对照光源像面与锐利剪影实像，最后将「1字屏」拖到透镜右侧对比孔径半影。
          </li>
        </ul>
      </div>

      <div className="standalone-note-block standalone-note-boundary">
        <h3>模型与科学边界</h3>
        <ul>
          <li>
            外部凸透镜处于空气中（<Formula><Var>n</Var><Op>=</Op><Var>n′</Var><Op>=</Op>1</Formula>），折射严格发生在理想薄透镜平面（默认{' '}
            <Formula><Var>x</Var><Op>=</Op>0</Formula>），3D 玻璃壳仅作外观呈现；光屏采用反向孔径 Fibonacci 采样与几何立体角加权模拟，不含波动衍射艾里斑，亮度经有界单调色调映射以兼顾大屏对比度。
          </li>
          <li>
            开启「空中示意像」时的悬浮实像仅为空间位置示意，实际教室空气中侧视不可见，须由光屏漫反射或从像后正对光束观察；真实玻璃透镜前后表面还存在微弱反射副像（前凸面镜成正立缩小虚像、后凹面镜成倒立实像），本模式聚焦主折射规律。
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
        <h3>眼球成像与晶状体变焦调节</h3>
        <ul>
          <li>
            <strong>结构类比</strong>：角膜与晶状体共同作用相当于一个<strong>焦距可变的凸透镜</strong>，瞳孔相当于光圈，<strong>视网膜</strong>相当于位置固定的<strong>光屏</strong>。外界物体经眼球折射，在视网膜上成<strong>倒立、缩小的实像</strong>（类似照相机），再由视神经传入大脑还原为正立视觉。
          </li>
          <li>
            <strong>正常眼的动态调节</strong>：视网膜到晶状体的距离固定不变，人眼依靠<strong>睫状体调节晶状体厚薄</strong>来改变焦距——看远物时睫状体放松，晶状体变薄、焦距最长，平行光恰好会聚在视网膜上；看近物时睫状体收缩，晶状体变厚、折光能力增强（焦距变短），把像重新拉回视网膜。
          </li>
          <li>
            <strong>望远镜延伸（开普勒式）</strong>：物镜（<Formula><Var>u</Var><Op>&gt;</Op>2<Var>f</Var></Formula>，如照相机）先成倒立缩小实像，目镜（<Formula><Var>u</Var><Op>&lt;</Op><Var>f</Var></Formula>，如放大镜）再将其放大成正立虚像，从而增大物体对人眼的视角。
          </li>
        </ul>
      </div>

      <div className="standalone-note-block">
        <h3>近视眼、远视眼成因与配镜矫正</h3>
        <ul>
          <li>
            <strong>近视眼</strong>：眼球前后径过长（眼轴 <Formula><Sym>Δ</Sym><Var>L</Var><Op>&gt;</Op>0</Formula>）或晶状体过厚、折光能力太强，远处物体的像落在<strong>视网膜前方</strong>。需佩戴<strong>凹透镜</strong>，利用其<strong>发散作用</strong>推迟光线会聚，使像后移到视网膜上。
          </li>
          <li>
            <strong>远视眼与老花眼</strong>：远视眼因眼球前后径过短（<Formula><Sym>Δ</Sym><Var>L</Var><Op>&lt;</Op>0</Formula>）或晶状体过薄、折光能力太弱（老花眼则因睫状体调节衰退、看近时晶状体变厚不足），近处物体的像落在<strong>视网膜后方</strong>。需佩戴<strong>凸透镜</strong>，利用其<strong>会聚作用</strong>提前光线会聚，使像前移到视网膜上。
          </li>
          <li>
            <strong>镜片度数与焦距</strong>：光焦度 <Formula><Var>Φ</Var><Op>=</Op><Frac num="1" den={<Var>f</Var>} /></Formula>（<Formula><Var>f</Var></Formula> 单位为 <Unit>m</Unit>，光焦度单位为屈光度 <Unit>D</Unit>），日常“度数”为 <Formula>100<Op>/</Op>|<Var>f</Var>|</Formula>（<Formula><Var>f</Var></Formula> 取 <Unit>m</Unit>，若取 <Unit>cm</Unit> 则为 <Formula>10000<Op>/</Op>|<Var>f</Var>|</Formula>）；近视镜为负焦距（凹透镜），远视镜为正焦距（凸透镜）。
          </li>
        </ul>
      </div>

      <div className="standalone-note-block">
        <h3>结合动画这样理解</h3>
        <ul>
          <li>
            <strong>体验正常眼变焦</strong>：先点「正常眼」，在「看远 ∞」与「看近 25」之间切换，再拖动「晶状体 f」滑条，观察晶状体变厚/变薄如何把聚焦点拉回视网膜。
          </li>
          <li>
            <strong>观察像点前移与后移</strong>：依次点击「近视眼」「远视眼」「老花眼」或直接拖动「眼轴 ΔL」，对比焦点落在视网膜前/后时视网膜上的散焦光斑。
          </li>
          <li>
            <strong>验证凹/凸透镜矫正</strong>：点击「凹透镜」「凸透镜」或一键「精准配镜」，微调眼镜片度数滑条，直接看清凹透镜发散推后焦点、凸透镜会聚拉前焦点的光路变化。
          </li>
        </ul>
      </div>

      <div className="standalone-note-block standalone-note-boundary">
        <h3>模型与科学边界</h3>
        <ul>
          <li>
            本模式采用非对称介质<strong>约化眼 2×2 ABCD 矩阵</strong>（空气 <Formula><Var>n</Var><Op>=</Op>1</Formula> 到玻璃体 <Formula><Var>n′</Var><Op>=</Op>1.336</Formula>，放松焦距 <Formula><Var sub="max">f</Var><Op>=</Op>1.70<Unit>cm</Unit></Formula>）；为照顾教室后排可读性，3D 剖面眼球几何放大显示，但眼内像距与视网膜距之比{' '}
            <Formula><Frac num={<Var sub="e">v′</Var>} den={<Var sub="retina">v′</Var>} /></Formula> 严格由真实光学方程驱动。
          </li>
          <li>
            模型调节近点取 <Formula>10<Unit>cm</Unit></Formula>（对应青少年 <Formula>10<Unit>D</Unit></Formula> 调节极限，区别于教材常规明视距离 <Formula>25<Unit>cm</Unit></Formula>），精准配镜已计入镜眼距 <Formula><Var sub="gH">d</Var><Op>≈</Op>1.63<Unit>cm</Unit></Formula>，简化瞳孔与眼主平面重合，不包含非球面角膜与梯度折射率晶状体。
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
            <strong>眼睛本身也是凸透镜</strong>：实像应先用光屏承接再观察。若撤去光屏直接透过凸透镜看像，凸透镜所成的像 <Formula><Var>S′</Var></Formula> 会作为人眼的“物”发生<strong>二次成像</strong>，在视网膜上形成实像 <Formula><Var>S′′</Var></Formula>，再经大脑上下颠倒为视觉感受。
          </li>
          <li>
            <strong>眼睛从远到近靠近透镜的四段视觉变化</strong>：
            ① <strong>在 <Formula><Var>S′</Var></Formula> 后方大于近点（<Formula><Op>&gt;</Op>10<Unit>cm</Unit></Formula>）</strong>：视网膜成正立实像，大脑还原为<strong>清晰倒立像</strong>；
            ② <strong>在 <Formula><Var>S′</Var></Formula> 后方近点内</strong>：超出晶状体变焦极限，像落视网膜后，<strong>模糊倒立</strong>（小于眼焦距时出射光在眼内发散，无法在视网膜后汇聚成实像）；
            ③ <strong>恰好位于 <Formula><Var>S′</Var></Formula> 处</strong>：对人眼物距 <Formula><Var sub="e">u</Var><Op>=</Op>0</Formula>、像距 <Formula><Var sub="e">v</Var><Op>=</Op>0</Formula>，<strong>看不见像</strong>（注意：此时物体并不在凸透镜焦点上！）；
            ④ <strong>在 <Formula><Var>S′</Var></Formula> 前方（透镜与 <Formula><Var>S′</Var></Formula> 之间）</strong>：会聚光束尚未相交即入眼，<Formula><Var>S′</Var></Formula> 成为人眼的<strong>虚物（<Formula><Var sub="e">u</Var><Op>&lt;</Op>0</Formula>）</strong>，视网膜成<strong>倒立缩小实像</strong>，大脑颠倒后竟看到<strong>“正立”的像</strong>！
          </li>
        </ul>
      </div>

      <div className="standalone-note-block">
        <h3>虚物共轭、焦点平行光与戴凹镜变清</h3>
        <ul>
          <li>
            <strong>虚物成像总在视网膜前</strong>：由虚物公式{' '}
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
            （约化眼内对应{' '}
            <Formula>
              <Var sub="e">v′</Var>
              <Op>&lt;</Op>
              <Var>n′</Var>
              <Var sub="e">f</Var>
              <Op>=</Op>
              <Var sub="retina">v′</Var>
            </Formula>
            ，它与焦内成虚像 <Formula><Frac num="1" den={<Var>u</Var>} /><Op>+</Op><Frac num="1" den={<><Op>−</Op><Var>v</Var></>} /><Op>=</Op><Frac num="1" den={<Var>f</Var>} /></Formula> 互为共轭反函数）。因像 <Formula><Var>S′′</Var></Formula> 总落在一倍焦距以内（视网膜前，类似近视眼），通常“能看见正立像，但比较模糊”。
          </li>
          <li>
            <strong>三种让“像前正立像”变清晰的办法</strong>：① <strong>增大眼到虚物 <Formula><Var>S′</Var></Formula> 的距离</strong>（如物在焦点稍外、眼贴近透镜），使 <Formula><Var sub="e">v</Var></Formula> 逼近视网膜；② <strong>物放焦点处（<Formula><Var>u</Var><Op>=</Op><Var>f</Var></Formula>）</strong>，出射平行光入眼后恰好清晰聚焦在视网膜上，人眼反而看到<strong>非常清晰的正立放大像</strong>；③ 给眼睛戴上合适度数的<strong>凹透镜（近视镜）</strong>，把视网膜前的像推回视网膜！
          </li>
          <li>
            <strong>眼在透镜一倍焦距内恒看正立像</strong>：只要眼睛距凸透镜小于 <Formula><Var>f</Var></Formula>，无论物体多远，看到的都是正立像——这正是老花镜虽是凸透镜，但戴在眼前看世界始终正立的原因。
          </li>
        </ul>
      </div>

      <div className="standalone-note-block">
        <h3>结合动画这样理解</h3>
        <ul>
          <li>
            <strong>连续拖眼看翻转</strong>：保持「物距 20 cm」，在 3D 舞台上将人眼从 <Formula>50<Unit>cm</Unit></Formula> 缓慢拖向 <Formula>3<Unit>cm</Unit></Formula>，盯住右上角「裸眼基准（25 cm）/ 视网膜 / 大脑视觉」三连窗，亲眼见证“清晰倒立 → 模糊倒立 → 看不见 → 模糊正立”的全过程。
          </li>
          <li>
            <strong>一键复现经典情景</strong>：打开底栏右端「典型情景」，依次点击「像前看实像（模糊正立）」「像前戴凹镜（清晰正立）」「物在焦点（平行光正立）」与「眼在焦内看实像（恒正立）」。
          </li>
          <li>
            <strong>给虚物“配近视镜”</strong>：在「像前看实像」下点击「凹透镜」或「精准配镜」，观察光路略微发散后，视网膜上的倒立像如何瞬间变清晰。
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
            <strong>射影变换与纵横放大率差异</strong>：平面箭头常让人误以为实像只是“等比缩放”。实际上，薄透镜把物点{' '}
            <Formula>(<Var sub="1">x</Var>, <Var sub="1">y</Var>)</Formula> 映射为像点{' '}
            <Formula>
              <Var sub="2">x</Var><Op>=</Op><Frac num={<><Var>f</Var><Var sub="1">x</Var></>} den={<><Var sub="1">x</Var><Op>+</Op><Var>f</Var></>} />
            </Formula>、
            <Formula>
              <Var sub="2">y</Var><Op>=</Op><Frac num={<><Var>f</Var><Var sub="1">y</Var></>} den={<><Var sub="1">x</Var><Op>+</Op><Var>f</Var></>} />
            </Formula>
            （物在 <Formula><Var sub="1">x</Var><Op>&lt;</Op>0</Formula>）。横向放大率为{' '}
            <Formula><Var>m</Var><Op>=</Op><Op>−</Op><Frac num={<Var>v</Var>} den={<Var>u</Var>} /></Formula>，而沿主光轴的<strong>轴向（纵深）放大率</strong>大小为{' '}
            <Formula>|<Var sub="∥">m</Var>|<Op>=</Op><Var sup="2">m</Var></Formula>（在折射率为 <Formula><Var>n′</Var></Formula> 的介质中为{' '}
            <Formula>|<Var sub="∥">m</Var>|<Op>=</Op><Var>n′</Var><Var sup="2">m</Var></Formula>）。
          </li>
          <li>
            <strong>远压扁、近拉长</strong>：当物体远离透镜（<Formula>|<Var>m</Var>|<Op>&lt;</Op>1</Formula>）时，纵深按 <Formula><Var sup="2">m</Var></Formula> 剧烈压缩，像被压扁；当物体逼近焦点（<Formula>|<Var>m</Var>|<Op>&gt;</Op>1</Formula>）时，纵深被急剧拉长，近焦端比远焦端放大得多。
          </li>
        </ul>
      </div>

      <div className="standalone-note-block">
        <h3>2D 像点轨迹与 3D 球面七态</h3>
        <ul>
          <li>
            <strong>直线变直线（截距不变、斜率改变）</strong>：非竖直直线 <Formula><Var sub="1">y</Var><Op>=</Op><Var>k</Var><Var sub="1">x</Var><Op>+</Op><Var>b</Var></Formula> 成像后仍为直线{' '}
            <Formula><Var sub="2">y</Var><Op>=</Op>(<Var>k</Var><Op>−</Op><Frac num={<Var>b</Var>} den={<Var>f</Var>} />)<Var sub="2">x</Var><Op>+</Op><Var>b</Var></Formula>（与 <Formula><Var>y</Var></Formula> 轴截距 <Formula><Var>b</Var></Formula> 相同）；竖直直线仍成竖直直线。因此正方形、三角形的像会扭曲为梯形或不等边三角形。
          </li>
          <li>
            <strong>圆变圆锥曲线（球面七态）</strong>：圆（或 3D 足球）成像后仍是圆锥曲线。当球心从远到近靠近透镜，像依次呈现 7 种形态：
            <strong>① 扁椭球 → ② 严格球面</strong>（仅在 <Formula><Var>u</Var><Op>=</Op><Var>f</Var><Op>+</Op><Sqrt>(<Var>n′</Var><Var>f</Var>)<sup className="phys-sup">2</sup><Op>+</Op><Var sup="2">R</Var></Sqrt></Formula> 处）<strong>→ ③ 长椭球 → ④ 右抛物面</strong>（球右切焦面）<strong>→ ⑤ 双叶双曲面</strong>（球横跨焦面，实像虚像同时分裂）<strong>→ ⑥ 左抛物面</strong>（球左切焦面）<strong>→ ⑦ 焦内虚椭球</strong>。
          </li>
          <li>
            <strong>为何人眼看足球像“薄饼”却觉是圆？</strong>：人眼焦距极短（<Formula><Var>f</Var><Op>≈</Op>1.7<Unit>cm</Unit></Formula>），日常物距远大于 <Formula>2<Var>f</Var></Formula>，足球立体像被压成极薄的“薄饼”；但物体不透明，我们只接收正表面反射光，其在视网膜上投影仍接近平整圆形，再结合双眼视差与明暗才感知出立体球感。
          </li>
        </ul>
      </div>

      <div className="standalone-note-block">
        <h3>结合动画这样理解</h3>
        <ul>
          <li>
            <strong>先看 2D 像点轨迹</strong>：在「2D 光路图」下切换「圆 / 正方形 / 等边三角形」，观察发光点沿轮廓运动时，像点如何逐点描出椭圆、抛物线、双曲线或斜边梯形（留意圆的最高像点并非原圆最高点，而是更靠近焦点的物点）。
          </li>
          <li>
            <strong>切 3D 体验球面七态</strong>：点「2D 光路图 ⇄」切至「3D 立体像」，选「足球」并打开底部控制栏球面七态菜单，一键跳转观察从“扁椭球”到“双叶双曲面”的连续演变。
          </li>
          <li>
            <strong>用正方体与圆锥看清三维纵深畸变</strong>：切换「正方体」和「圆锥」观察近面放大更甚、远面缩小的棱台/截锥透视感；再开启「人眼视角」切入约化眼自动变焦（<Formula><Var>f</Var><Op>≈</Op>1.45<Op>~</Op>1.70<Unit>cm</Unit></Formula>）观察微缩实像与视网膜放大窗。
          </li>
        </ul>
      </div>

      <div className="standalone-note-block standalone-note-boundary">
        <h3>模型与科学边界</h3>
        <ul>
          <li>
            保持 <Formula>1:1</Formula> 真实 <Unit>cm</Unit> 光具座比例尺，按理想薄透镜三维射影变换逐点映射；开启「人眼视角」（<Formula><Var>f</Var><Op>≤</Op>2.2<Unit>cm</Unit></Formula>）时自动切入玻璃体折射率 <Formula><Var>n′</Var><Op>=</Op>1.336</Formula>，不代表完整生理眼球。
          </li>
          <li>
            右上角视网膜放大窗按中心弥散圆作均匀散焦近似（“相对清晰度”百分比为感知映射），不代表逐深度三维景深或波动光学衍射成像。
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
            <strong>突破近轴与单色假设</strong>：初中薄透镜公式假设光线极贴近主光轴（<Formula>sin<Var>θ</Var><Op>≈</Op><Var>θ</Var></Formula>）且为单色光。真实透镜具有一定<strong>厚度</strong>与<strong>球面曲率</strong>，光线在前后两个球面上严格遵守矢量<strong>斯涅尔折射定律</strong>{' '}
            <Formula>
              <Var sub="1">n</Var>sin<Var sub="1">θ</Var>
              <Op>=</Op>
              <Var sub="2">n</Var>sin<Var sub="2">θ</Var>
            </Formula>
            。当口径增大、光线斜入射或使用白光时，出射光线不再交于理想一点，这些偏离统称为<strong>像差</strong>。
          </li>
        </ul>
      </div>

      <div className="standalone-note-block">
        <h3>六大经典像差一览（5 种单色像差 + 色差）</h3>
        <ul>
          <li>
            <strong>球差</strong>：平行于主光轴的边缘光线入射角更大、偏折更强，会聚在近轴焦点<strong>前方</strong>，使像点糊成圆斑。缩小光圈、增大球面半径 <Formula>|<Var>R</Var>|</Formula> 或使用非球面镜可显著改善。
          </li>
          <li>
            <strong>色差</strong>：光学材料存在色散——蓝紫光（F 线）折射率大于红光（C 线），导致<strong>蓝光焦距更短、红光焦距更长</strong>，像边缘泛出紫/红彩边。工程上常用冕牌与火石玻璃胶合成<strong>消色差双合透镜</strong>。
          </li>
          <li>
            <strong>彗差</strong>：轴外斜入射平行光经透镜不同环带折射后，交点偏离且大小不一，叠加成形似<strong>彗星拖尾</strong>的不对称光斑。
          </li>
          <li>
            <strong>像散</strong>：斜入射光束在<strong>子午面（T）</strong>与<strong>弧矢面（S）</strong>等效曲率不同，前后聚焦成两条互相垂直的短焦线，中间形成最小弥散圆。
          </li>
          <li>
            <strong>场曲</strong>：各视场角的清晰像点不落在平面上，而是落在一张向透镜弯曲的<strong>匹兹伐曲面</strong>上，导致中心清晰时边缘失焦。
          </li>
          <li>
            <strong>畸变</strong>：放大率随视场角变化，只改变几何形状而不降低清晰度——<strong>前置光阑</strong>导致边缘放大率偏小，呈<strong>桶形畸变</strong>；<strong>后置光阑</strong>导致边缘放大率偏大，呈<strong>枕形畸变</strong>。
          </li>
        </ul>
      </div>

      <div className="standalone-note-block">
        <h3>结合动画这样理解</h3>
        <ul>
          <li>
            <strong>逐项拆解六类像差</strong>：依次点击顶栏「球差 / 色差 / 彗差 / 像散 / 场曲 / 畸变」，对照左上角实时追迹读数（纵向球差、轴向色差 C–F、18° 像散差、20° 子午场曲等），看清各类像差的 3D 光路特征。
          </li>
          <li>
            <strong>对比三种光学材料</strong>：在「色差」与「球差」下切换 <code>N-BK7</code>（冕牌玻璃，低色散）、<code>N-SF11</code>（重火石玻璃，高折射率、强色散）与 <code>PMMA</code>（有机玻璃），直观感受色散强弱如何拉大红蓝焦点间距。
          </li>
          <li>
            <strong>调曲率与光阑位置</strong>：拖动「|R|」滑条体会球面越弯（<Formula>|<Var>R</Var>|</Formula> 越小）球差越严重；在「畸变」下切换「前置（桶形）」与「后置（枕形）」，看光阑位置如何翻转网格弯曲方向。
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
