#!/usr/bin/env python3
"""Publish the latest retouched diagram into assets/diagrams/<slug>/ while archiving prior/intermediate versions into _external/versions/diagrams/<slug>/."""

import argparse
import datetime
import os
import shutil
import subprocess
import sys

import oxipng

REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))


def compress_png(src_path: str, dst_path: str, lossless: bool = False, quality: str = '84-96') -> tuple[int, int]:
    """Compress PNG via pngquant + oxipng (or oxipng only when lossless=True)."""
    sz_before = os.path.getsize(src_path)
    if lossless:
        shutil.copyfile(src_path, dst_path)
    else:
        res = subprocess.run(
            ['pngquant', f'--quality={quality}', '--speed=1', '--force', '--output', dst_path, src_path],
            capture_output=True,
            text=True,
        )
        if res.returncode != 0:
            shutil.copyfile(src_path, dst_path)
    oxipng.optimize(dst_path, dst_path, level=4, strip=oxipng.StripChunks.safe())
    sz_after = os.path.getsize(dst_path)
    return sz_before, sz_after


def main() -> int:
    parser = argparse.ArgumentParser(description='Publish latest diagram and archive old/intermediate versions.')
    parser.add_argument('--slug', required=True, help='Diagram slug under assets/diagrams/<slug>/')
    parser.add_argument('--src', required=True, help='Source PNG file to publish as latest')
    parser.add_argument('--name', help='Target filename inside assets/diagrams/<slug>/ (defaults to basename of --src)')
    parser.add_argument('--lossless', action='store_true', help='Use lossless oxipng only (skip pngquant)')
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
    sz0, sz1 = compress_png(args.src, dest_file, lossless=args.lossless, quality=args.quality)
    pct = (1.0 - sz1 / sz0) * 100.0 if sz0 else 0.0
    print(f'Published {dest_file}: {sz0/1024:.1f} KB -> {sz1/1024:.1f} KB (-{pct:.1f}%)')
    return 0


if __name__ == '__main__':
    sys.exit(main())
