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
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

const PACK_DIR = join('deliverables', 'PhysicsVizLab合集');

function discoverCatalogEntries() {
  const shotsRaw = JSON.parse(readFileSync(join('storyboard', 'shots.json'), 'utf-8'));
  const shotsScenes = shotsRaw.scenes ?? {};
  const scenesRoot = 'scenes';
  const map = new Map();

  for (const topicDir of readdirSync(scenesRoot, { withFileTypes: true })) {
    if (!topicDir.isDirectory()) continue;
    const topicPath = join(scenesRoot, topicDir.name);
    for (const sceneDir of readdirSync(topicPath, { withFileTypes: true })) {
      if (!sceneDir.isDirectory()) continue;
      const manifestPath = join(topicPath, sceneDir.name, 'scene.json');
      if (!existsSync(manifestPath)) continue;
      const manifest = JSON.parse(readFileSync(manifestPath, 'utf-8'));
      const slug = sceneDir.name;
      const catalog = manifest.catalog ?? {};
      const label = catalog.label ?? shotsScenes[slug]?.label ?? manifest.title ?? slug;
      map.set(slug, {
        id: slug,
        label,
        title: manifest.title ?? label,
        grade: manifest.grade ?? '初中',
        topic: catalog.topic ?? topicDir.name,
        topicLabel: catalog.topicLabel ?? topicDir.name,
        chapter: catalog.chapter ?? '',
        summary: catalog.summary ?? manifest.title ?? '',
        tags: Array.isArray(catalog.tags) ? catalog.tags : [],
        renderEngine: catalog.renderEngine ?? '2d',
        version: manifest.version ?? '1.0.0',
      });
    }
  }

  const ordered = [];
  for (const slug of Object.keys(shotsScenes)) {
    if (map.has(slug)) {
      ordered.push(map.get(slug));
      map.delete(slug);
    }
  }
  for (const entry of map.values()) ordered.push(entry);
  return ordered;
}

function renderCatalogHtml(items) {
  const safeJson = JSON.stringify(items).replace(/<\/script/gi, '<\\/script');
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="renderer" content="webkit" />
  <meta name="force-rendering" content="webkit" />
  <meta http-equiv="X-UA-Compatible" content="IE=edge,chrome=1" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>PhysicsVizLab 合集</title>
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
    html, body { margin: 0; padding: 0; min-height: 100vh; background: var(--bg); color: var(--text); font-family: "Microsoft YaHei", "PingFang SC", system-ui, sans-serif; }
    button, input { font: inherit; color: inherit; }
    button { cursor: pointer; border: 1px solid #3c5874; border-radius: 10px; background: #13243a; }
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
    .btn { min-height: 36px; padding: 0 12px; font-size: 0.85rem; font-weight: 600; white-space: nowrap; }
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
          card.innerHTML =
            '<div class="card-top"><span>' + item.topicLabel + (item.chapter ? ' · ' + item.chapter : '') + '</span>' +
            '<span class="badge">' + String(item.renderEngine || '2d').toUpperCase() + '</span></div>' +
            '<h2>' + item.label + '</h2>' +
            '<p>' + item.summary + '</p>' +
            '<div class="card-foot"><span>' + item.grade + ' · ' + item.sizeLabel + '</span></div>';

          const foot = card.querySelector('.card-foot');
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
      fullscreenBtn.addEventListener('click', () => {
        if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
        else document.documentElement.requestFullscreen?.().catch(() => {});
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
  const entries = discoverCatalogEntries();

  mkdirSync(PACK_DIR, { recursive: true });

  const catalogItems = [];
  for (const entry of entries) {
    const lessonPath = join(PACK_DIR, entry.topicLabel, `${entry.label}.html`);
    if (!existsSync(lessonPath)) {
      console.log(`[CATALOG] Building missing standalone scene "${entry.id}"…`);
      execFileSync('node', ['tools/media/build-offline-html.mjs', '--scene', entry.id], { stdio: 'inherit' });
    }
    const bytes = statSync(lessonPath).size;
    catalogItems.push({
      ...entry,
      href: `./${encodeURIComponent(entry.topicLabel)}/${encodeURIComponent(entry.label)}.html`,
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
  const indexPath = join(PACK_DIR, 'index.html');
  writeFileSync(indexPath, indexHtml, 'utf-8');
  const indexBytes = Buffer.byteLength(indexHtml, 'utf-8');
  console.log(
    `[CATALOG] ${PACK_DIR} · index.html ${(indexBytes / 1024).toFixed(1)} KiB · `
    + `${catalogItems.length} scenes (on-demand) · built in ${((Date.now() - startedAt) / 1000).toFixed(1)}s`,
  );
}

main();
