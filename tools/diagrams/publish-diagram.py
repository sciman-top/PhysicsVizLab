#!/usr/bin/env python3
"""Publish the latest retouched diagram into assets/diagrams/<slug>/ while archiving prior/intermediate versions into _external/versions/diagrams/<slug>/."""

import argparse
import datetime
import os
import shutil
import subprocess
import sys
import tempfile

REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))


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
    args = parser.parse_args()

    target_name = args.name or os.path.basename(args.src)
    dest_dir = os.path.join(REPO_ROOT, 'assets', 'diagrams', args.slug)
    archive_dir = os.path.join(REPO_ROOT, '_external', 'versions', 'diagrams', args.slug)
    os.makedirs(dest_dir, exist_ok=True)
    os.makedirs(archive_dir, exist_ok=True)

    stamp = datetime.datetime.now().strftime('%Y%m%d-%H%M%S')
    dest_file = os.path.join(dest_dir, target_name)

    # Archive previous published version if it exists
    if os.path.exists(dest_file):
        stem, ext = os.path.splitext(target_name)
        archived_prev = os.path.join(archive_dir, f'{stem}_prev_{stamp}{ext}')
        shutil.copyfile(dest_file, archived_prev)
        print(f'Archived previous version -> {archived_prev}')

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

    return 0


if __name__ == '__main__':
    sys.exit(main())
