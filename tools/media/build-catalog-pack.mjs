/**
 * Build the unified, scalable offline collection index:
 *   `deliverables/PhysicsVizLab合集/`
 *     ├── `index.html` (lightweight ~13 KiB catalog shell)
 *     └── `<专题>/` (standalone single-file HTML lessons, also directly shareable)
 *
 * Each standalone lesson lives once inside `PhysicsVizLab合集/<专题>/<中文名>.html`
 * with zero duplicate copies in `deliverables/`. Opening a lesson loads it on
 * demand into a single active iframe; returning or switching destroys the
 * previous iframe (`about:blank` + remove) to release RAM and WebGL contexts.
 */
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { COLLECTION_DIR as PACK_DIR, discoverScenes } from './discover-scenes.mjs';

const ATTRIBUTION = JSON.parse(readFileSync('src/design/attribution.json', 'utf-8'));
const escapeHtmlAttr = (value) => value
  .replaceAll('&', '&amp;')
  .replaceAll('"', '&quot;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;');

function computeSourceInputsDigest() {
  const roots = [
    'src',
    'scenes',
    'assets/models',
    'assets/nameplates',
    'tools/media',
    'tools/vite',
    'vite.config.ts',
    'vite.offline.config.ts',
    'index.html',
    'package.json',
    'pnpm-lock.yaml',
    'REUSE.toml',
    'LICENSE',
    'LICENSES',
    'CONTENT_LICENSE.md',
    'THIRD_PARTY_NOTICES.md',
  ];
  const files = [];
  const walk = (relPath) => {
    if (!existsSync(relPath)) return;
    const st = statSync(relPath);
    if (st.isDirectory()) {
      for (const name of readdirSync(relPath).sort()) {
        if (name.endsWith('.blend') || name.endsWith('.blend1')) continue;
        walk(`${relPath}/${name}`);
      }
    } else if (st.isFile()) {
      files.push(relPath);
    }
  };
  for (const r of roots) walk(r);
  files.sort();
  const h = createHash('sha256');
  for (const f of files) {
    h.update(f);
    h.update('\0');
    h.update(readFileSync(f));
    h.update('\0');
  }
  return { sourceInputsSha256: h.digest('hex'), sourceInputFileCount: files.length };
}

function renderCatalogHtml(items) {
  const safeJson = JSON.stringify(items).replace(/<\/script/gi, '<\\/script');
  const catalogJsonLd = JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'Collection',
    name: `${ATTRIBUTION.projectName} 初中物理动画合集`,
    inLanguage: 'zh-CN',
    author: {
      '@type': 'Person',
      name: ATTRIBUTION.author.displayName,
      alternateName: [ATTRIBUTION.author.brandName, ATTRIBUTION.author.githubHandle],
      url: ATTRIBUTION.repositoryUrl,
    },
    copyrightHolder: {
      '@type': 'Person',
      name: ATTRIBUTION.author.copyrightHolder,
    },
    license: ATTRIBUTION.licenses.content.url,
    url: ATTRIBUTION.repositoryUrl,
  }, null, 2).replace(/<\/script/gi, '<\\/script');
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="renderer" content="webkit" />
  <meta name="force-rendering" content="webkit" />
  <meta http-equiv="X-UA-Compatible" content="IE=edge,chrome=1" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="author" content="${escapeHtmlAttr(ATTRIBUTION.author.metaAuthor)}" />
  <meta name="copyright" content="${escapeHtmlAttr(ATTRIBUTION.licenses.metaCopyright)}" />
  <meta name="license" content="${escapeHtmlAttr(ATTRIBUTION.licenses.dualSummary)}" />
  <title>PhysicsVizLab 初中物理动画合集</title>
  <script type="application/ld+json">
${catalogJsonLd}
  </script>
  <style>
    :root {
      color-scheme: dark;
      --bg: #07111f;
      --surface: rgba(11, 21, 36, 0.94);
      --card: rgba(16, 33, 55, 0.9);
      --line: #29425e;
      --text: #eef4fb;
      --muted: #adc0d5;
      --accent: #5ce0b2;
      --topbar-height: 56px;
    }
    * { box-sizing: border-box; }
    html, body { margin: 0; padding: 0; min-height: 100vh; background: var(--bg); color: var(--text); font-family: "Microsoft YaHei", "PingFang SC", system-ui, sans-serif; user-select: none; -webkit-user-select: none; }
    input[type="search"] { user-select: text; -webkit-user-select: text; }
    button, input { font: inherit; color: inherit; }
    button { cursor: pointer; border: 1px solid #3c5874; border-radius: 10px; background: #13243a; touch-action: manipulation; }
    button:hover { border-color: #74ba9e; background: #18324a; }
    .app { min-height: 100vh; display: flex; flex-direction: column; }
    .topbar {
      position: sticky; top: 0; z-index: 40; width: 100%; min-height: var(--topbar-height);
      padding: 8px 20px; display: flex; align-items: center; gap: 16px;
      background: var(--surface); border-bottom: 1px solid rgba(148, 163, 184, 0.16);
    }
    .brand { display: inline-flex; align-items: center; gap: 10px; font-size: 0.96rem; font-weight: 800; flex-shrink: 0; }
    .brand-mark { width: 32px; height: 32px; display: grid; place-items: center; border-radius: 10px; background: var(--accent); color: #08201a; font-size: 1.6rem; line-height: 1; }
    .crumb { display: inline-flex; align-items: center; gap: 10px; min-width: 0; color: var(--muted); font-size: 0.9rem; }
    .crumb strong { color: var(--text); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .actions { margin-left: auto; display: flex; align-items: center; gap: 8px; flex-shrink: 0; }
    .btn { min-height: 40px; padding: 0 15px; font-size: 0.92rem; font-weight: 600; white-space: nowrap; }
    .btn.primary { border-color: var(--accent); background: var(--accent); color: #06231b; }
    .catalog-view { width: min(1320px, 100%); margin: 0 auto; padding: 28px clamp(16px, 4vw, 48px) 48px; display: grid; gap: 20px; }
    .hero h1 { margin: 0; font-size: clamp(1.5rem, 3vw, 2.2rem); letter-spacing: -0.02em; }
    .hero p { margin: 8px 0 0; color: var(--muted); font-size: 0.94rem; }
    .toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
    .search { flex: 1 1 260px; min-height: 40px; padding: 0 14px; border: 1px solid #35506d; border-radius: 10px; background: #0b192c; font-size: 0.9rem; }
    .pills { display: flex; flex-wrap: wrap; gap: 6px; }
    .pill { min-height: 34px; padding: 0 12px; border-radius: 999px; font-size: 0.84rem; }
    .pill.active { border-color: var(--accent); background: var(--accent); color: #06231b; font-weight: 700; }
    .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(290px, 1fr)); gap: 14px; }
    .card {
      display: grid; gap: 10px; text-align: left; padding: 16px 18px; border-radius: 16px;
      background: var(--card); border: 1px solid var(--line); align-content: start;
    }
    .card-top { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 0.78rem; color: var(--muted); }
    .badge { padding: 2px 7px; border-radius: 6px; font-size: 0.72rem; font-weight: 700; color: var(--accent); background: rgba(92, 224, 178, 0.14); }
    .card h2 { margin: 0; font-size: 1.08rem; }
    .card p { margin: 0; font-size: 0.84rem; line-height: 1.5; color: var(--muted); }
    .card-foot { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-top: 4px; font-size: 0.78rem; color: var(--muted); }
    .fav-btn { min-height: 28px; padding: 0 9px; border-radius: 8px; font-size: 0.76rem; }
    .fav-btn.starred { border-color: #ffd36b; color: #ffd36b; }
    .stage-host { width: 100%; height: calc(100vh - var(--topbar-height)); background: #0e1726; overflow: hidden; }
    .stage-frame { display: block; width: 100%; height: 100%; border: 0; }
    .hidden { display: none !important; }
    .empty { grid-column: 1 / -1; text-align: center; padding: 36px 0; color: var(--muted); }
    .catalog-footer { margin-top: 12px; padding-top: 14px; border-top: 1px solid rgba(148, 163, 184, 0.16); color: var(--muted); font-size: 0.8rem; line-height: 1.6; display: flex; flex-wrap: wrap; justify-content: space-between; gap: 8px 18px; }
  </style>
</head>
<body>
  <div class="app">
    <header class="topbar">
      <span class="brand">
        <span class="brand-mark" aria-hidden="true">∿</span>
        <span>PhysicsVizLab</span>
      </span>
      <div id="crumb" class="crumb hidden">
        <button id="back-btn" type="button" class="btn">← 返回目录</button>
        <strong id="active-title"></strong>
      </div>
      <div class="actions">
        <button id="fullscreen-btn" type="button" class="btn">全屏</button>
      </div>
    </header>

    <main id="catalog-view" class="catalog-view">
      <section class="hero">
        <h1>PhysicsVizLab 初中物理动画合集</h1>
        <p>按需从本地磁盘加载单个动画，返回目录或切换动画时自动卸载并释放内存与显存；子目录内各 HTML 亦可单独拷贝分享。</p>
      </section>
      <div class="toolbar">
        <input id="search" class="search" type="search" placeholder="搜索动画名称、专题、章节或关键词…" aria-label="搜索动画" />
        <div id="topic-pills" class="pills" role="group" aria-label="按专题筛选"></div>
      </div>
      <div id="grid" class="grid" aria-live="polite"></div>
      <footer class="catalog-footer" aria-label="作者与许可信息">
        <span>作者：${ATTRIBUTION.author.displayName} · 公众号：${ATTRIBUTION.author.wechatOfficialAccount} · ${ATTRIBUTION.author.qqGroup}</span>
        <span>许可：代码 ${ATTRIBUTION.licenses.code.spdx} / 原创 3D 资产与教学动画内容 ${ATTRIBUTION.licenses.content.name}（非商业教学免费使用，推荐保留画面署名）</span>
      </footer>
    </main>

    <section id="stage-host" class="stage-host hidden" aria-label="动画播放舞台"></section>
  </div>

  <script>
    (function () {
      const ITEMS = ${safeJson};
      const FAV_KEY = 'pvl_catalog_favs_v1';
      const catalogView = document.getElementById('catalog-view');
      const stageHost = document.getElementById('stage-host');
      const crumb = document.getElementById('crumb');
      const activeTitle = document.getElementById('active-title');
      const backBtn = document.getElementById('back-btn');
      const searchInput = document.getElementById('search');
      const topicPills = document.getElementById('topic-pills');
      const grid = document.getElementById('grid');
      const fullscreenBtn = document.getElementById('fullscreen-btn');

      let activeTopic = 'all';
      let activeFrame = null;
      let favs = new Set();
      try {
        const saved = JSON.parse(localStorage.getItem(FAV_KEY) || '[]');
        if (Array.isArray(saved)) favs = new Set(saved);
      } catch {}

      function saveFavs() {
        try { localStorage.setItem(FAV_KEY, JSON.stringify([...favs])); } catch {}
      }

      function unmountStage() {
        if (activeFrame) {
          try { activeFrame.src = 'about:blank'; } catch {}
          activeFrame.remove();
          activeFrame = null;
        }
        stageHost.innerHTML = '';
        stageHost.classList.add('hidden');
        crumb.classList.add('hidden');
        catalogView.classList.remove('hidden');
        if (window.location.hash) {
          try { history.replaceState(null, '', '#'); } catch {}
        }
      }

      function openScene(item) {
        unmountStage();
        const iframe = document.createElement('iframe');
        iframe.className = 'stage-frame';
        iframe.title = item.label;
        iframe.dataset.sceneId = item.id;
        iframe.src = item.href + '#embed=1';
        stageHost.appendChild(iframe);
        activeFrame = iframe;
        activeTitle.textContent = item.topicLabel + ' / ' + item.label;
        catalogView.classList.add('hidden');
        stageHost.classList.remove('hidden');
        crumb.classList.remove('hidden');
        try { history.replaceState(null, '', '#scene=' + encodeURIComponent(item.id)); } catch {}
      }

      function renderTopics() {
        const topics = new Map();
        for (const item of ITEMS) topics.set(item.topic, item.topicLabel);
        const buttons = [
          { key: 'all', label: '全部 (' + ITEMS.length + ')' },
          ...(favs.size > 0 ? [{ key: 'fav', label: '收藏 (' + favs.size + ')' }] : []),
          ...[...topics.entries()].map(([k, v]) => ({ key: k, label: v })),
        ];
        topicPills.innerHTML = '';
        for (const b of buttons) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'pill' + (activeTopic === b.key ? ' active' : '');
          btn.textContent = b.label;
          btn.addEventListener('click', () => {
            activeTopic = b.key;
            renderTopics();
            renderGrid();
          });
          topicPills.appendChild(btn);
        }
      }

      function renderGrid() {
        const q = searchInput.value.trim().toLowerCase();
        const list = ITEMS.filter((item) => {
          if (activeTopic === 'fav' && !favs.has(item.id)) return false;
          if (activeTopic !== 'all' && activeTopic !== 'fav' && item.topic !== activeTopic) return false;
          if (!q) return true;
          const hay = [item.label, item.title, item.topicLabel, item.chapter, item.summary, ...(item.tags || [])].join(' ').toLowerCase();
          return hay.includes(q);
        });
        grid.innerHTML = '';
        if (list.length === 0) {
          const empty = document.createElement('p');
          empty.className = 'empty';
          empty.textContent = '未找到匹配的动画。';
          grid.appendChild(empty);
          return;
        }
        for (const item of list) {
          const card = document.createElement('article');
          card.className = 'card';

          const cardTop = document.createElement('div');
          cardTop.className = 'card-top';
          const topicSpan = document.createElement('span');
          topicSpan.textContent = item.topicLabel + (item.chapter ? ' · ' + item.chapter : '');
          const badgeSpan = document.createElement('span');
          badgeSpan.className = 'badge';
          badgeSpan.textContent = String(item.renderEngine || '2d').toUpperCase();
          cardTop.appendChild(topicSpan);
          cardTop.appendChild(badgeSpan);

          const heading = document.createElement('h2');
          heading.textContent = item.label;

          const desc = document.createElement('p');
          desc.textContent = item.summary;

          const foot = document.createElement('div');
          foot.className = 'card-foot';
          const metaSpan = document.createElement('span');
          metaSpan.textContent = item.grade + ' · ' + item.sizeLabel;
          foot.appendChild(metaSpan);

          card.appendChild(cardTop);
          card.appendChild(heading);
          card.appendChild(desc);
          card.appendChild(foot);

          const btnRow = document.createElement('div');
          btnRow.style.display = 'flex';
          btnRow.style.gap = '6px';

          const favBtn = document.createElement('button');
          favBtn.type = 'button';
          favBtn.className = 'fav-btn' + (favs.has(item.id) ? ' starred' : '');
          favBtn.textContent = favs.has(item.id) ? '★ 已收藏' : '☆ 收藏';
          favBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            if (favs.has(item.id)) favs.delete(item.id); else favs.add(item.id);
            if (activeTopic === 'fav' && favs.size === 0) activeTopic = 'all';
            saveFavs();
            renderTopics();
            renderGrid();
          });

          const openBtn = document.createElement('button');
          openBtn.type = 'button';
          openBtn.className = 'fav-btn btn primary';
          openBtn.style.minHeight = '28px';
          openBtn.textContent = '打开动画';
          openBtn.addEventListener('click', () => openScene(item));

          btnRow.appendChild(favBtn);
          btnRow.appendChild(openBtn);
          foot.appendChild(btnRow);
          grid.appendChild(card);
        }
      }

      backBtn.addEventListener('click', unmountStage);
      searchInput.addEventListener('input', renderGrid);
      const syncFullscreenBtn = () => {
        const active = Boolean(document.fullscreenElement || document.webkitFullscreenElement);
        fullscreenBtn.textContent = active ? '退出全屏' : '全屏';
        fullscreenBtn.setAttribute('aria-pressed', active ? 'true' : 'false');
      };
      document.addEventListener('fullscreenchange', syncFullscreenBtn);
      document.addEventListener('webkitfullscreenchange', syncFullscreenBtn);
      syncFullscreenBtn();

      fullscreenBtn.addEventListener('click', () => {
        if (document.fullscreenElement || document.webkitFullscreenElement) {
          (document.exitFullscreen || document.webkitExitFullscreen)?.call(document)?.catch(() => {});
        } else {
          (document.documentElement.requestFullscreen || document.documentElement.webkitRequestFullscreen)?.call(document.documentElement)?.catch(() => {});
        }
      });

      renderTopics();
      renderGrid();

      const hashParams = new URLSearchParams(window.location.hash.replace(/^#[/]?/, ''));
      const initialId = hashParams.get('scene');
      if (initialId) {
        const target = ITEMS.find((x) => x.id === initialId);
        if (target) openScene(target);
      }
    })();
  </script>
</body>
</html>
`;
}

function main() {
  const startedAt = Date.now();
  const entries = discoverScenes();

  mkdirSync(PACK_DIR, { recursive: true });

  const catalogItems = [];
  for (const entry of entries) {
    const lessonPath = join(PACK_DIR, entry.topicLabel, entry.fileName);
    if (!existsSync(lessonPath)) {
      console.log(`[CATALOG] Building missing standalone scene "${entry.id}"…`);
      execFileSync('node', ['tools/media/build-offline-html.mjs', '--scene', entry.id], { stdio: 'inherit' });
    }
    const bytes = statSync(lessonPath).size;
    catalogItems.push({
      ...entry,
      href: `./${encodeURIComponent(entry.topicLabel)}/${encodeURIComponent(entry.fileName)}`,
      sizeBytes: bytes,
      sizeLabel: bytes >= 1024 * 1024
        ? `${(bytes / 1024 / 1024).toFixed(2)} MB`
        : `${Math.round(bytes / 1024)} KB`,
    });
  }

  const indexHtml = renderCatalogHtml(catalogItems);
  if (/=\s*["']https?:\/\//i.test(indexHtml)) {
    console.error('[CATALOG] self-check failed: catalog index.html contains external http(s) URL.');
    process.exit(1);
  }
  for (const snippet of ['<meta name="author"', 'type="application/ld+json"', ATTRIBUTION.author.displayName, ATTRIBUTION.author.brandName, ATTRIBUTION.licenses.content.name]) {
    if (!indexHtml.includes(snippet)) {
      console.error(`[CATALOG] self-check failed: missing required attribution snippet "${snippet}".`);
      process.exit(1);
    }
  }
  const indexPath = join(PACK_DIR, 'index.html');
  writeFileSync(indexPath, indexHtml, 'utf-8');
  const indexBytes = Buffer.byteLength(indexHtml, 'utf-8');

  // Bundle complete local license & third-party notice files inside a dedicated subfolder
  // so the collection root stays ultra-clean (only `index.html`, topic folders, and `许可与校验/`).
  const META_SUBDIR = '许可与校验';
  const metaDir = join(PACK_DIR, META_SUBDIR);
  mkdirSync(metaDir, { recursive: true });
  const bundledLicenses = [
    { src: 'LICENSE', dst: 'LICENSE.txt' },
    { src: 'LICENSES/CC-BY-NC-SA-4.0.txt', dst: 'CC-BY-NC-SA-4.0.txt' },
    { src: 'CONTENT_LICENSE.md', dst: 'CONTENT_LICENSE.md' },
    { src: 'THIRD_PARTY_NOTICES.md', dst: 'THIRD_PARTY_NOTICES.md' },
  ];
  for (const { src, dst } of bundledLicenses) {
    copyFileSync(src, join(metaDir, dst));
    // Clean up legacy root-level copy if present from an earlier build
    rmSync(join(PACK_DIR, dst), { force: true });
  }
  rmSync(join(PACK_DIR, 'BUILD_SHA256.json'), { force: true });

  // Emit PowerPoint / WPS classroom companion launcher & embedding guide (ADR-058)
  const PPT_SUBDIR = 'PPT联动工具';
  const pptDir = join(PACK_DIR, PPT_SUBDIR);
  mkdirSync(pptDir, { recursive: true });

  const launcherCmd = [
    '@echo off',
    'setlocal EnableExtensions',
    'chcp 65001 >nul',
    'REM PhysicsVizLab PPT/WPS zero-plugin fullscreen HTML launcher (ADR-058)',
    'REM Usage: drag any lesson .html onto this script, or invoke from PPT action button:',
    'REM   PPT无边框全屏启动器.cmd "..\\电学\\滑动变阻器.html" "mode=path&conn=AD&p=0.7"',
    'set "TARGET=%~1"',
    'set "QUERY=%~2"',
    'if "%TARGET%"=="" set "TARGET=%~dp0..\\index.html"',
    'for %%I in ("%TARGET%") do set "ABS_TARGET=%%~fI"',
    'set "URL_PATH=%ABS_TARGET:\\=/%"',
    'set "TARGET_URL=file:///%URL_PATH%"',
    'if not "%QUERY%"=="" set "TARGET_URL=%TARGET_URL%?%QUERY%"',
    'set "BROWSER="',
    'for %%B in ("%ProgramFiles(x86)%\\Microsoft\\Edge\\Application\\msedge.exe" "%ProgramFiles%\\Microsoft\\Edge\\Application\\msedge.exe" "%ProgramFiles%\\Google\\Chrome\\Application\\chrome.exe" "%ProgramFiles(x86)%\\Google\\Chrome\\Application\\chrome.exe") do (',
    '  if not defined BROWSER if exist %%~B set "BROWSER=%%~B"',
    ')',
    'if defined BROWSER (',
    '  start "" "%BROWSER%" --app="%TARGET_URL%" --start-fullscreen',
    ') else (',
    '  start "" "%TARGET_URL%"',
    ')',
    'endlocal',
    '',
  ].join('\r\n');
  writeFileSync(join(pptDir, 'PPT无边框全屏启动器.cmd'), launcherCmd, 'utf-8');

  const pptGuideMd = [
    '# PhysicsVizLab · PowerPoint / WPS 演示联动与嵌入指南',
    '',
    '本合集中的所有单课 HTML 均为**零外网、单文件离线课件**，可与 `.pptx` 同目录拷 U 盘离线使用。',
    '',
    '## 方式一：零插件无边框全屏联动（跨教室 / 公开课最稳，强烈推荐）',
    '',
    '1. 将你的 `.pptx` 与整个 `PhysicsVizLab合集` 文件夹（或单课 `.html`）放在同一个父目录下。',
    '2. 在 PowerPoint / WPS 幻灯片中放一张实验截图或按钮，选中后点击 **【插入 → 超链接】**，指向同目录的单课 `.html`（如 `PhysicsVizLab合集/电学/滑动变阻器.html`）。',
    '   - 若希望隐藏浏览器地址栏、像全屏 PPT 页一样弹出，可将本目录的 `PPT无边框全屏启动器.cmd` 设为动作程序，或直接把任意单课 `.html` 拖到该 `.cmd` 图标上即可无边框全屏打开；讲完按 `Alt+F4` 瞬间回到当前 PPT 页。',
    '3. **分页直达指定实验状态（URL 参数预设）**：',
    '   - 滑动变阻器：`滑动变阻器.html?mode=path&conn=BC&p=0.25`（支持 `mode=structure|assembly|path|analysis|equiv|quad`、`conn`、`p`、`xray=1`）',
    '   - 焦耳定律：`焦耳定律.html?I=3&R=4&speed=1&tracer=1`',
    '   - 直流电动机：`直流电动机.html?mode=manual_swap&revB=1&B=1&I=1&F=1`',
    '',
    '## 方式二：在 PPT / WPS 幻灯片画框内直接交互（仅限固定授课电脑）',
    '',
    '- **原理**：微软原生 `.pptx` 格式不包含现代 Chromium/WebGL2 引擎（旧 ActiveX WebBrowser 为已淘汰的 IE11 内核，不支持 Three.js/ES6），若必须在幻灯片画框内直接拖拽交互，须在授课电脑安装基于 **Microsoft Edge WebView2** 的网页加载项。',
    '- **前提条件**：',
    '  1. 授课电脑已安装 **Edge WebView2 Runtime**（Win11 与新版 Win10 已内置；老旧机房可提前备好微软官方 Evergreen Standalone 离线安装包）。',
    '  2. 在固定授课电脑上安装支持本地 HTML 的 WebView2 加载项（PowerPoint/WPS 通用开源 WebView2 加载项，或新版 WPS 演示原生【插入 → HTML/网页】组件）。',
    '  3. 插入时务必选用**相对路径**指向与 `.pptx` 同目录的单文件 `.html`。',
    '- **重要提醒**：若将 `.pptx` 拷至**未安装该插件**的陌生教室电脑，页内网页框将无法显示，公开课请务必保留方式一（超链接/无边框启动器）作为兜底。',
    '',
  ].join('\r\n');
  writeFileSync(join(pptDir, 'PPT与WPS嵌入使用指南.md'), pptGuideMd, 'utf-8');

  // Emit reproducible SHA-256 build receipt for all shipped offline files & bundled licenses
  const sha256Of = (buf) => createHash('sha256').update(buf).digest('hex');
  let gitHead = 'unknown';
  let gitDirty = null;
  try {
    gitHead = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf-8' }).trim();
    gitDirty = execFileSync('git', ['status', '--porcelain'], { encoding: 'utf-8' }).trim().length > 0;
  } catch {
    // Non-git environment fallback
  }
  const receiptFiles = [
    {
      relativePath: 'index.html',
      sizeBytes: indexBytes,
      sha256: sha256Of(Buffer.from(indexHtml, 'utf-8')),
    },
    ...bundledLicenses.map(({ dst }) => {
      const abs = join(metaDir, dst);
      const buf = readFileSync(abs);
      return {
        relativePath: `${META_SUBDIR}/${dst}`,
        sizeBytes: buf.byteLength,
        sha256: sha256Of(buf),
      };
    }),
    ...entries.map((entry) => {
      const rel = `${entry.topicLabel}/${entry.fileName}`;
      const abs = join(PACK_DIR, entry.topicLabel, entry.fileName);
      const buf = readFileSync(abs);
      return {
        id: entry.id,
        relativePath: rel,
        sizeBytes: buf.byteLength,
        sha256: sha256Of(buf),
      };
    }),
    ...['PPT无边框全屏启动器.cmd', 'PPT与WPS嵌入使用指南.md'].map((name) => {
      const buf = readFileSync(join(pptDir, name));
      return { relativePath: `${PPT_SUBDIR}/${name}`, sizeBytes: buf.byteLength, sha256: sha256Of(buf) };
    }),
  ];
  const { sourceInputsSha256, sourceInputFileCount } = computeSourceInputsDigest();
  const receiptPath = join(metaDir, 'BUILD_SHA256.json');
  writeFileSync(
    receiptPath,
    `${JSON.stringify({ builtAt: new Date().toISOString(), gitHead, gitDirty, sourceInputsSha256, sourceInputFileCount, files: receiptFiles }, null, 2)}\n`,
    'utf-8',
  );

  console.log(
    `[CATALOG] ${PACK_DIR} · index.html ${(indexBytes / 1024).toFixed(1)} KiB · `
    + `${catalogItems.length} scenes (on-demand) · receipt ${META_SUBDIR}/BUILD_SHA256.json · built in ${((Date.now() - startedAt) / 1000).toFixed(1)}s`,
  );
}

main();
