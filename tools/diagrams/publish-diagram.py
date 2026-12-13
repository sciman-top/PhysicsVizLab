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
import datetime
import os
import shutil
import subprocess
import sys
import tempfile

import diagram_source

REPO_ROOT = diagram_source.REPO_ROOT
AUDIT_ROOT = os.path.join(REPO_ROOT, '_external', 'diagrams-audit')
TESSDATA_CANDIDATES = (os.environ.get('PVL_TESSDATA_DIR'), os.path.join(REPO_ROOT, '.tools', 'tessdata'))


def compress_png(src_path: str, dst_path: str, skip_quant: bool = False, quality: str = '84-96') -> tuple[int, int]:
    """Compress PNG via pngquant (Unicode-safe via ASCII temp staging) or copy directly when skip_quant=True."""
    sz_before = os.path.getsize(src_path)
    if skip_quant:
        shutil.copyfile(src_path, dst_path)
    else:
        with tempfile.TemporaryDirectory(prefix='pvl_quant_') as tmpdir:
            tmp_in = os.path.join(tmpdir, 'in.png')
            tmp_out = os.path.join(tmpdir, 'out.png')
            shutil.copyfile(src_path, tmp_in)
            res = subprocess.run(
                ['pngquant', f'--quality={quality}', '--speed=1', '--force', '--output', tmp_out, tmp_in],
                capture_output=True,
                text=True,
            )
            if res.returncode == 0 and os.path.exists(tmp_out):
                shutil.copyfile(tmp_out, dst_path)
            else:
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


def main() -> int:
    parser = argparse.ArgumentParser(description='Publish latest diagram and archive old/intermediate versions.')
    parser.add_argument('--slug', required=True, help='Diagram slug under assets/diagrams/<slug>/')
    parser.add_argument('--src', required=True, help='Source PNG file to publish as latest')
    parser.add_argument('--name', help='Target filename inside assets/diagrams/<slug>/ (defaults to basename of --src)')
    parser.add_argument('--svg', help='Editable SVG source file to publish alongside the final PNG')
    parser.add_argument('--svg-name', help='Target SVG filename inside assets/diagrams/<slug>/ (defaults to basename of --svg)')
    parser.add_argument('--layers', nargs='*', default=[], help='Supporting layer PNGs referenced by --svg (e.g. base_clean.png, fg_hardware.png)')
    parser.add_argument('--no-compress', action='store_true', help='Skip pngquant and copy PNG directly (no lossless oxipng pass)')
    parser.add_argument('--quality', default='84-96', help='pngquant quality range (default: 84-96)')
    parser.add_argument('--archive', nargs='*', default=[], help='Extra intermediate files to archive into _external/versions/diagrams/<slug>/')
    parser.add_argument('--baseline', help='PNG to diff against for the change-region audit (defaults to the previous published version)')
    parser.add_argument('--no-audit', action='store_true', help='Skip the change-region diff and the OCR label audit')
    parser.add_argument('--audit-only', action='store_true', help='Run the audits on --src and exit without publishing anything')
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
