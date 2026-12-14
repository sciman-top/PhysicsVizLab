#!/usr/bin/env python3
"""Publish the latest retouched diagram into assets/diagrams/<slug>/ while archiving prior/intermediate versions into _external/versions/diagrams/<slug>/.

Every publish also runs two review aids into _external/diagrams-audit/<slug>/
(never a gate, never evidence) and refreshes the provenance sidecar source.json:

* change-region diff - ImageMagick highlights which pixels differ from the
  previous version, so a "surgical" edit can be checked for collateral damage;
* OCR label audit    - Tesseract dumps every text fragment it sees in the final
  PNG, to be compared against the intended labels (an AI polish pass turns
  `50Hz` into `20Hz`, bends standard numbers and misspells brands).

Both need external programs on PATH (`magick`, `tesseract`) and are skipped with
a notice when absent. Chinese labels need chi_sim.traineddata: Tesseract's own
tessdata folder, $PVL_TESSDATA_DIR, or .tools/tessdata/. Stdlib only.

Usage:
  python tools/diagrams/publish-diagram.py --slug <slug> --src <final.png> [--svg <diagram.svg>] [--layers <png>...]
  python tools/diagrams/publish-diagram.py --slug <slug> --src <final.png> --baseline <old.png> --audit-only
"""

import argparse
import base64
import datetime
import html
import os
import shutil
import subprocess
import sys
import tempfile

import diagram_source

REPO_ROOT = diagram_source.REPO_ROOT
AUDIT_ROOT = os.path.join(REPO_ROOT, '_external', 'diagrams-audit')
TESSDATA_CANDIDATES = (os.environ.get('PVL_TESSDATA_DIR'), os.path.join(REPO_ROOT, '.tools', 'tessdata'))


def compress_png(src_path: str, dst_path: str, skip_quant: bool = False, quality: str = '75-98') -> tuple[int, int]:
    """Compress PNG via pngquant (Unicode-safe via ASCII temp staging) or copy directly when skip_quant=True."""
    sz_before = os.path.getsize(src_path)
    if skip_quant:
        if os.path.abspath(src_path) != os.path.abspath(dst_path):
            shutil.copyfile(src_path, dst_path)
    else:
        with tempfile.TemporaryDirectory(prefix='pvl_quant_') as tmpdir:
            tmp_in = os.path.join(tmpdir, 'in.png')
            tmp_out = os.path.join(tmpdir, 'out.png')
            shutil.copyfile(src_path, tmp_in)
            res = subprocess.run(
                ['pngquant', f'--quality={quality}', '--speed=1', '--strip', '--force', '--output', tmp_out, tmp_in],
                capture_output=True,
                text=True,
            )
            if res.returncode == 0 and os.path.exists(tmp_out):
                shutil.copyfile(tmp_out, dst_path)
            elif os.path.abspath(src_path) != os.path.abspath(dst_path):
                shutil.copyfile(src_path, dst_path)
    sz_after = os.path.getsize(dst_path)
    return sz_before, sz_after


def find_tessdata() -> str | None:
    """A tessdata directory that holds chi_sim, so Chinese labels are readable to Tesseract."""
    for candidate in TESSDATA_CANDIDATES:
        if candidate and os.path.isfile(os.path.join(candidate, 'chi_sim.traineddata')):
            return candidate
    return None


def audit_ocr(png_path: str, out_txt: str) -> list[str] | None:
    """Write every text fragment Tesseract sees in `png_path` to `out_txt`; None when unavailable."""
    tesseract = shutil.which('tesseract')
    if not tesseract:
        print('audit: tesseract not on PATH; OCR label audit skipped', file=sys.stderr)
        return None
    tessdata = find_tessdata()
    with tempfile.TemporaryDirectory(prefix='pvl_ocr_') as tmpdir:
        tmp_in = os.path.join(tmpdir, 'in.png')
        shutil.copyfile(png_path, tmp_in)
        cmd = [tesseract, tmp_in, 'stdout', '-l', 'chi_sim+eng' if tessdata else 'eng', '--psm', '11']
        if tessdata:
            cmd += ['--tessdata-dir', tessdata]
        res = subprocess.run(cmd, capture_output=True, text=True, encoding='utf-8', errors='replace')
    if res.returncode != 0:
        print(f'audit: tesseract exited with code {res.returncode}: {res.stderr.strip()[:200]}', file=sys.stderr)
        return None
    lines = [line.strip() for line in res.stdout.splitlines() if line.strip()]
    with open(out_txt, 'w', encoding='utf-8', newline='\n') as fh:
        fh.write('\n'.join(lines) + '\n')
    return lines


def audit_change_region(old_png: str, new_png: str, out_png: str, fuzz: str = '3%') -> int | None:
    """Count pixels that differ between two versions and write a red-highlight diff; None when unavailable."""
    magick = shutil.which('magick')
    if not magick:
        print('audit: magick not on PATH; change-region diff skipped', file=sys.stderr)
        return None
    with tempfile.TemporaryDirectory(prefix='pvl_diff_') as tmpdir:
        tmp_old = os.path.join(tmpdir, 'old.png')
        tmp_new = os.path.join(tmpdir, 'new.png')
        tmp_diff = os.path.join(tmpdir, 'diff.png')
        shutil.copyfile(old_png, tmp_old)
        shutil.copyfile(new_png, tmp_new)
        res = subprocess.run(
            [
                magick, 'compare', '-metric', 'AE', '-fuzz', fuzz,
                '-highlight-color', 'red', '-lowlight-color', 'none',
                tmp_old, tmp_new, tmp_diff,
            ],
            capture_output=True,
            text=True,
        )
        if not os.path.exists(tmp_diff) or os.path.getsize(tmp_diff) == 0:
            # ImageMagick refuses to compare images of different sizes; that is a layout change, not a patch.
            print(f'audit: change-region diff unavailable: {res.stderr.strip()[:200]}', file=sys.stderr)
            return None
        shutil.copyfile(tmp_diff, out_png)
    # `compare` prints the metric on stderr and exits 1 whenever the images differ.
    token = (res.stderr.strip().split() or [''])[0]
    try:
        return int(float(token))
    except ValueError:
        return None


def run_audits(slug: str, final_png: str, baseline: str | None, stamp: str) -> None:
    audit_dir = os.path.join(AUDIT_ROOT, slug)
    os.makedirs(audit_dir, exist_ok=True)
    if baseline:
        diff_png = os.path.join(audit_dir, f'{stamp}-diff.png')
        changed = audit_change_region(baseline, final_png, diff_png)
        if changed is not None:
            print(f'audit: change-region diff -> {diff_png} ({changed} px differ from baseline)')
    else:
        print('audit: no baseline version; change-region diff skipped')

    ocr_txt = os.path.join(audit_dir, f'{stamp}-ocr.txt')
    lines = audit_ocr(final_png, ocr_txt)
    if lines is not None:
        langs = 'chi_sim+eng' if find_tessdata() else 'eng only, no chi_sim.traineddata'
        print(f'audit: OCR label audit ({langs}) -> {ocr_txt} ({len(lines)} text fragments)')


def export_webp(src_png: str, dst_webp: str, quality: int = 94) -> tuple[int, int] | None:
    """Export high-quality WebP alongside PNG using Pillow; None when Pillow is absent."""
    try:
        from PIL import Image
    except ImportError:
        print('WARNING: Pillow not installed; WebP export skipped', file=sys.stderr)
        return None
    sz0 = os.path.getsize(src_png)
    with Image.open(src_png) as img:
        img.save(dst_webp, format='WEBP', quality=quality, method=6)
    return sz0, os.path.getsize(dst_webp)


def build_offline_html(src_image: str, dst_html: str, title: str, native_w: int, native_h: int) -> int:
    """Generate a self-contained, zero-CDN, zero-toolbar 16:9 teaching HTML viewer with one-click export."""
    ext = os.path.splitext(src_image)[1].lower()
    mime = 'image/webp' if ext == '.webp' else 'image/png'
    with open(src_image, 'rb') as fh:
        b64 = base64.b64encode(fh.read()).decode('ascii')
    safe_title = html.escape(title)
    stem = html.escape(os.path.splitext(os.path.basename(dst_html))[0].replace('_离线展示', ''))
    is_4k = native_w >= 3840
    alt_w, alt_h, alt_label = (2560, 1440, '2K PNG') if is_4k else (3840, 2160, '4K PNG')
    primary_label = '4K' if is_4k else '2K'
    doc = f"""<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>{safe_title}</title>
<style>
  * {{ box-sizing: border-box; margin: 0; padding: 0; }}
  html, body {{
    width: 100%; height: 100%; overflow: hidden;
    background: #0f1115; font-family: "Microsoft YaHei", system-ui, sans-serif;
  }}
  #stage {{
    width: 100vw; height: 100vh; display: flex;
    align-items: center; justify-content: center;
    cursor: default; user-select: none;
  }}
  #diagram-img {{
    max-width: 100vw; max-height: 100vh;
    width: auto; height: auto; object-fit: contain;
    display: block; transition: transform 0.18s ease;
  }}
  #stage.zoomed {{ overflow: auto; display: block; }}
  #stage.zoomed #diagram-img {{ max-width: none; max-height: none; margin: 0 auto; }}
  /* Zero-toolbar by default: subtle export drawer appears only on bottom-right hover or pressing E */
  #hud-trigger {{
    position: fixed; right: 12px; bottom: 12px; z-index: 20;
    opacity: 0; transition: opacity 0.2s ease;
    display: flex; gap: 6px; padding: 6px 8px;
    background: rgba(18, 22, 30, 0.86); border: 1px solid rgba(255,255,255,0.14);
    border-radius: 8px; backdrop-filter: blur(6px);
  }}
  #hud-trigger:hover, #hud-trigger.open {{ opacity: 1; }}
  #hud-trigger button {{
    background: rgba(255,255,255,0.10); color: #f1f5f9; border: 0;
    border-radius: 5px; padding: 5px 10px; font-size: 12px; cursor: pointer;
  }}
  #hud-trigger button:hover {{ background: rgba(56, 189, 248, 0.35); }}
  #hud-note {{
    color: #94a3b8; font-size: 11px; align-self: center; padding: 0 4px;
  }}
  @media print {{ #hud-trigger {{ display: none !important; }} body {{ background: #fff; }} }}
</style>
</head>
<body>
  <main id="stage" title="按 E 打开/隐藏导出菜单，按 F 全屏，双击切换 1:1 缩放">
    <img id="diagram-img" src="data:{mime};base64,{b64}" width="{native_w}" height="{native_h}" alt="{safe_title}">
  </main>
  <aside id="hud-trigger" aria-label="导出与视图控制">
    <span id="hud-note">原生 {native_w}×{native_h}</span>
    <button type="button" onclick="exportImg({native_w},{native_h},'image/png','png')">导出 {primary_label} PNG</button>
    <button type="button" onclick="exportImg({native_w},{native_h},'image/webp','webp')">导出 {primary_label} WebP</button>
    <button type="button" onclick="exportImg({alt_w},{alt_h},'image/png','png')" title="基于 {native_w}×{native_h} 原图高质量导出">导出 {alt_label}</button>
    <button type="button" onclick="toggleZoom()">1:1 / 适应</button>
    <button type="button" onclick="toggleFs()">全屏</button>
  </aside>
<script>
  const img = document.getElementById('diagram-img');
  const stage = document.getElementById('stage');
  const hud = document.getElementById('hud-trigger');
  function exportImg(w, h, mime, ext) {{
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const ctx = c.getContext('2d');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, w, h);
    c.toBlob(blob => {{
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = '{stem}_' + w + 'x' + h + '.' + ext;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    }}, mime, 0.95);
  }}
  function toggleZoom() {{ stage.classList.toggle('zoomed'); }}
  function toggleFs() {{
    if (!document.fullscreenElement) document.documentElement.requestFullscreen().catch(() => {{}});
    else document.exitFullscreen().catch(() => {{}});
  }}
  stage.addEventListener('dblclick', toggleZoom);
  document.addEventListener('keydown', e => {{
    if (e.key === 'e' || e.key === 'E') hud.classList.toggle('open');
    else if (e.key === 'f' || e.key === 'F') toggleFs();
    else if (e.key === 'z' || e.key === 'Z') toggleZoom();
    else if (e.key === 'Escape') hud.classList.remove('open');
  }});
</script>
</body>
</html>
"""
    with open(dst_html, 'w', encoding='utf-8', newline='\n') as fh:
        fh.write(doc)
    return os.path.getsize(dst_html)


def main() -> int:
    parser = argparse.ArgumentParser(description='Publish latest diagram and archive old/intermediate versions.')
    parser.add_argument('--slug', required=True, help='Diagram slug under assets/diagrams/<slug>/')
    parser.add_argument('--src', required=True, help='Source PNG file to publish as latest')
    parser.add_argument('--name', help='Target filename inside assets/diagrams/<slug>/ (defaults to basename of --src)')
    parser.add_argument('--svg', help='Editable SVG source file to publish alongside the final PNG')
    parser.add_argument('--svg-name', help='Target SVG filename inside assets/diagrams/<slug>/ (defaults to basename of --svg)')
    parser.add_argument('--layers', nargs='*', default=[], help='Supporting layer PNGs referenced by --svg (e.g. base_clean.png, fg_hardware.png)')
    parser.add_argument('--no-compress', action='store_true', help='Skip pngquant and copy PNG directly (no lossless oxipng pass)')
    parser.add_argument('--quality', default='75-98', help='pngquant quality range (default: 75-98)')
    parser.add_argument('--quant', action='store_true', help='Also emit a visually lossless quantized sibling (<stem>_轻量.png) alongside the lossless PNG')
    parser.add_argument('--deliver-dir', help='Optional clean teacher-facing deliverable folder to mirror final PNG/quant/WebP/HTML only (zero source clutter)')
    parser.add_argument('--archive', nargs='*', default=[], help='Extra intermediate files to archive into _external/versions/diagrams/<slug>/')
    parser.add_argument('--baseline', help='PNG to diff against for the change-region audit (defaults to the previous published version)')
    parser.add_argument('--no-audit', action='store_true', help='Skip the change-region diff and the OCR label audit')
    parser.add_argument('--audit-only', action='store_true', help='Run the audits on --src and exit without publishing anything')
    parser.add_argument('--webp', action='store_true', help='Also export a high-quality WebP sibling next to the final PNG')
    parser.add_argument('--webp-quality', type=int, default=94, help='WebP export quality 1-100 (default: 94)')
    parser.add_argument('--html', action='store_true', help='Also generate a self-contained offline teaching HTML viewer')
    parser.add_argument('--html-name', help='Target offline HTML filename (defaults to <stem>_离线展示.html)')
    args = parser.parse_args()

    stamp = datetime.datetime.now().strftime('%Y%m%d-%H%M%S')
    if args.audit_only:
        if not os.path.exists(args.src):
            print(f'ERROR: source not found: {args.src}', file=sys.stderr)
            return 1
        baseline = args.baseline if args.baseline and os.path.exists(args.baseline) else None
        run_audits(args.slug, args.src, baseline, stamp)
        return 0

    target_name = args.name or os.path.basename(args.src)
    dest_dir = os.path.join(REPO_ROOT, 'assets', 'diagrams', args.slug)
    archive_dir = os.path.join(REPO_ROOT, '_external', 'versions', 'diagrams', args.slug)
    os.makedirs(dest_dir, exist_ok=True)
    os.makedirs(archive_dir, exist_ok=True)

    dest_file = os.path.join(dest_dir, target_name)

    # Archive previous published version if it exists; it is also the default audit baseline
    baseline = None
    if os.path.exists(dest_file):
        stem, ext = os.path.splitext(target_name)
        archived_prev = os.path.join(archive_dir, f'{stem}_prev_{stamp}{ext}')
        shutil.copyfile(dest_file, archived_prev)
        baseline = archived_prev
        print(f'Archived previous version -> {archived_prev}')

    if args.baseline:
        if os.path.exists(args.baseline):
            baseline = args.baseline
        else:
            print(f'WARNING: --baseline not found, using the previous published version: {args.baseline}', file=sys.stderr)

    # Archive any extra intermediate files
    if args.archive:
        batch_dir = os.path.join(archive_dir, f'intermediates_{stamp}')
        os.makedirs(batch_dir, exist_ok=True)
        for p in args.archive:
            if os.path.exists(p):
                shutil.copyfile(p, os.path.join(batch_dir, os.path.basename(p)))
        print(f'Archived intermediates -> {batch_dir}')

    # Compress & publish new latest version
    sz0, sz1 = compress_png(args.src, dest_file, skip_quant=args.no_compress, quality=args.quality)
    pct = (1.0 - sz1 / sz0) * 100.0 if sz0 else 0.0
    print(f'Published {dest_file}: {sz0/1024:.1f} KB -> {sz1/1024:.1f} KB (-{pct:.1f}%)')

    # Publish editable SVG source if provided
    if args.svg:
        if not os.path.exists(args.svg):
            print(f'ERROR: SVG source not found: {args.svg}', file=sys.stderr)
            return 1
        svg_name = args.svg_name or os.path.basename(args.svg)
        dest_svg = os.path.join(dest_dir, svg_name)
        if os.path.abspath(args.svg) != os.path.abspath(dest_svg):
            if os.path.exists(dest_svg):
                s_stem, s_ext = os.path.splitext(svg_name)
                archived_svg = os.path.join(archive_dir, f'{s_stem}_prev_{stamp}{s_ext}')
                shutil.copyfile(dest_svg, archived_svg)
                print(f'Archived previous SVG -> {archived_svg}')
            shutil.copyfile(args.svg, dest_svg)
        print(f'Published SVG -> {dest_svg}')
    else:
        print('WARNING: --svg not provided; assets/diagrams/<slug>/ should track an editable .svg source.', file=sys.stderr)

    # Publish supporting layer PNGs referenced by the SVG (direct copy, no lossless re-pack)
    for layer_path in args.layers:
        if not os.path.exists(layer_path):
            print(f'WARNING: layer file not found, skipping: {layer_path}', file=sys.stderr)
            continue
        lname = os.path.basename(layer_path)
        dest_layer = os.path.join(dest_dir, lname)
        shutil.copyfile(layer_path, dest_layer)
        print(f'Published layer {dest_layer} ({os.path.getsize(dest_layer)/1024:.1f} KB)')

    # Optional high-quality WebP sibling
    dest_webp = None
    if args.webp:
        w_stem, _ = os.path.splitext(target_name)
        dest_webp = os.path.join(dest_dir, f'{w_stem}.webp')
        res_webp = export_webp(dest_file, dest_webp, quality=args.webp_quality)
        if res_webp is not None:
            print(f'Published WebP -> {dest_webp} ({res_webp[1]/1024:.1f} KB, q={args.webp_quality})')
        else:
            dest_webp = None

    # Optional visually lossless quantized PNG sibling (<stem>_轻量.png)
    dest_quant = None
    if args.quant:
        q_stem, _ = os.path.splitext(target_name)
        dest_quant = os.path.join(dest_dir, f'{q_stem}_轻量.png')
        q0, q1 = compress_png(dest_file, dest_quant, skip_quant=False, quality=args.quality)
        q_pct = (1.0 - q1 / q0) * 100.0 if q0 else 0.0
        print(f'Published quantized PNG -> {dest_quant} ({q1/1024:.1f} KB, -{q_pct:.1f}%)')

    # Optional self-contained zero-toolbar offline teaching HTML viewer
    dest_html = None
    if args.html:
        h_stem, _ = os.path.splitext(target_name)
        html_name = args.html_name or f'{h_stem.replace("_精修定稿", "")}_离线展示.html'
        dest_html = os.path.join(dest_dir, html_name)
        w_px, h_px = diagram_source._image_size(dest_file)
        existing_sidecar = diagram_source.load_sidecar(dest_dir)
        title = (existing_sidecar.get('title') if existing_sidecar else None) or args.slug
        embed_src = dest_webp if dest_webp and os.path.exists(dest_webp) else dest_file
        sz_html = build_offline_html(embed_src, dest_html, title, w_px or 2560, h_px or 1440)
        print(f'Published offline HTML -> {dest_html} ({sz_html/1024:.1f} KB, zero-CDN, self-contained)')

    # Optional clean teacher-facing delivery mirror (final artifacts only, no source/JSON/MD/base_clean)
    if args.deliver_dir:
        os.makedirs(args.deliver_dir, exist_ok=True)
        for fp in (dest_file, dest_quant, dest_webp, dest_html):
            if fp and os.path.exists(fp):
                shutil.copyfile(fp, os.path.join(args.deliver_dir, os.path.basename(fp)))
        print(f'Mirrored clean deliverables -> {args.deliver_dir}')

    if not args.no_audit:
        run_audits(args.slug, dest_file, baseline, stamp)

    # The sidecar's file inventory must follow the files that were just published
    sidecar, _ = diagram_source.refresh(dest_dir, args.slug)
    print(f'Source sidecar -> {os.path.join(dest_dir, diagram_source.SIDECAR_NAME)} ({len(sidecar["files"])} files)')
    if sidecar['origin'].get('recordStatus') != 'complete' or sidecar['verification'].get('status') != 'verified':
        print('WARNING: provenance or verification is not complete in source.json; fill in its human-owned sections.', file=sys.stderr)

    return 0


if __name__ == '__main__':
    sys.exit(main())
