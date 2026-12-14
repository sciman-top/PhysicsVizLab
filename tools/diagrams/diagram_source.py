#!/usr/bin/env python3
"""Provenance sidecar for `assets/diagrams/<slug>/`: `source.json`.

The machine-owned `files` section (path, role, SHA-256, size, pixel size) is
rebuilt from disk on every refresh. The human-owned sections (`title`, `origin`,
`processing`, `verification`, `thirdPartyMarks`) are created once from a template
and then preserved verbatim, so republishing a diagram can neither leave its
provenance stale nor silently rewrite what the author recorded.

Why it exists: these diagrams start from AI-generated base images. Which parts
are generated, which were erased, and which were rebuilt as SVG vectors is
exactly what a teacher or reviewer cannot see in the final PNG, and what the
repo could not answer for its first three diagrams (generator never recorded).

Usage (stdlib only, any Python 3.11+):
  python tools/diagrams/diagram_source.py --slug <slug>           # create/refresh files[]
  python tools/diagrams/diagram_source.py --slug <slug> --check    # exit 1 when stale or missing
"""

import argparse
import datetime
import hashlib
import json
import os
import re
import sys

REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
DIAGRAMS_ROOT = os.path.join(REPO_ROOT, 'assets', 'diagrams')
SIDECAR_NAME = 'source.json'
SCHEMA_VERSION = 1
_HREF_PNG = re.compile(r'''(?:xlink:)?href\s*=\s*["']([^"']+\.png)["']''', re.IGNORECASE)


def _attribution_fields() -> dict[str, str]:
    """License and author strings come from the single attribution source of truth."""
    with open(os.path.join(REPO_ROOT, 'src', 'design', 'attribution.json'), encoding='utf-8') as fh:
        attribution = json.load(fh)
    return {
        'license': attribution['licenses']['content']['name'],
        'copyright': attribution['licenses']['assetCopyright'],
        'author': attribution['author']['metaAuthor'],
    }


def _template() -> dict:
    """Human-owned sections for a diagram published for the first time."""
    return {
        'title': None,
        'origin': {
            # "ai-assisted" | "hand-authored" | "photo" | "render" | "unrecorded"
            'kind': 'unrecorded',
            # true / false, or null while unknown
            'aiBaseImage': None,
            'generator': {'service': None, 'model': None, 'prompt': None},
            # "complete" | "partial" | "unrecorded"
            'recordStatus': 'unrecorded',
            'note': 'Record where the base image came from (service, model, prompt, references). '
                    'An AI base image may carry material, mood and layout only; wiring topology, '
                    'labels and values belong to the SVG vector layer.',
        },
        'processing': [],
        'verification': {
            # "verified" | "partial" | "unrecorded"
            'status': 'unrecorded',
            'items': [],
        },
        'thirdPartyMarks': None,
    }


def _svg_referenced_pngs(svg_path: str) -> set[str]:
    with open(svg_path, encoding='utf-8', errors='replace') as fh:
        return {os.path.basename(m) for m in _HREF_PNG.findall(fh.read())}


def _image_size(path: str) -> tuple[int | None, int | None]:
    try:
        from PIL import Image  # optional: pixel size is skipped when Pillow is absent
    except ImportError:
        return None, None
    try:
        with Image.open(path) as img:
            return img.size
    except OSError:
        return None, None


def collect_files(slug_dir: str) -> list[dict]:
    """Inventory of every published file next to the sidecar (the sidecar itself excluded)."""
    referenced: set[str] = set()
    for name in os.listdir(slug_dir):
        if name.lower().endswith('.svg'):
            referenced |= _svg_referenced_pngs(os.path.join(slug_dir, name))

    files = []
    for name in sorted(os.listdir(slug_dir)):
        full = os.path.join(slug_dir, name)
        if name == SIDECAR_NAME or not os.path.isfile(full):
            continue
        lower = name.lower()
        if lower.endswith('.svg'):
            role = 'svg'
        elif name in referenced:
            role = 'layer'
        elif lower.endswith('.png'):
            role = 'final'
        else:
            role = 'support'
        with open(full, 'rb') as fh:
            digest = hashlib.sha256(fh.read()).hexdigest()
        width, height = _image_size(full) if lower.endswith(('.png', '.webp')) else (None, None)
        files.append({
            'path': name,
            'role': role,
            'sha256': digest,
            'sizeBytes': os.path.getsize(full),
            'width': width,
            'height': height,
        })
    return files


def load_sidecar(slug_dir: str) -> dict | None:
    path = os.path.join(slug_dir, SIDECAR_NAME)
    if not os.path.isfile(path):
        return None
    with open(path, encoding='utf-8') as fh:
        return json.load(fh)


def build_sidecar(slug_dir: str, slug: str, existing: dict | None = None) -> dict:
    human = {key: existing[key] for key in _template() if existing and key in existing} if existing else {}
    merged = _template()
    merged.update(human)
    return {
        'schemaVersion': SCHEMA_VERSION,
        'slug': slug,
        **_attribution_fields(),
        **merged,
        'files': collect_files(slug_dir),
        'refreshedAt': existing.get('refreshedAt') if existing else None,
    }


def is_current(slug_dir: str, slug: str) -> bool:
    existing = load_sidecar(slug_dir)
    if not existing:
        return False
    return existing.get('files') == collect_files(slug_dir) and existing.get('slug') == slug


def refresh(slug_dir: str, slug: str, write: bool = True) -> tuple[dict, bool]:
    """Return (sidecar, changed). `changed` means the on-disk files differ from the recorded inventory."""
    existing = load_sidecar(slug_dir)
    changed = not is_current(slug_dir, slug)
    if not (write and changed):
        return build_sidecar(slug_dir, slug, existing), changed
    sidecar = build_sidecar(slug_dir, slug, existing)
    sidecar['refreshedAt'] = datetime.datetime.now().astimezone().isoformat(timespec='seconds')
    with open(os.path.join(slug_dir, SIDECAR_NAME), 'w', encoding='utf-8', newline='\n') as fh:
        json.dump(sidecar, fh, ensure_ascii=False, indent=2)
        fh.write('\n')
    return sidecar, changed


def main() -> int:
    parser = argparse.ArgumentParser(description='Create/refresh/check the diagram provenance sidecar source.json.')
    parser.add_argument('--slug', required=True, help='Diagram slug under assets/diagrams/<slug>/')
    parser.add_argument('--check', action='store_true', help='Only report whether source.json is current (exit 1 when not)')
    args = parser.parse_args()

    slug_dir = os.path.join(DIAGRAMS_ROOT, args.slug)
    if not os.path.isdir(slug_dir):
        print(f'ERROR: no such diagram folder: {slug_dir}', file=sys.stderr)
        return 2

    if args.check:
        if is_current(slug_dir, args.slug):
            print(f'[source] {args.slug}: source.json is current')
            return 0
        print(f'[source] {args.slug}: source.json is stale or missing; run without --check to refresh', file=sys.stderr)
        return 1

    sidecar, changed = refresh(slug_dir, args.slug)
    if not changed:
        print(f'[source] {args.slug}: source.json already current')
    else:
        print(f'[source] {args.slug}: wrote source.json ({len(sidecar["files"])} files)')
    origin = sidecar.get('origin', {})
    if origin.get('recordStatus') != 'complete' or sidecar.get('verification', {}).get('status') != 'verified':
        print(f'[source] {args.slug}: provenance is "{origin.get("recordStatus")}", verification is '
              f'"{sidecar.get("verification", {}).get("status")}" - fill in the human-owned sections of '
              f'{os.path.join(slug_dir, SIDECAR_NAME)}', file=sys.stderr)
    return 0


if __name__ == '__main__':
    sys.exit(main())
