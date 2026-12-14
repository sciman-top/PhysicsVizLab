#!/usr/bin/env python3
"""Validate and synchronize diagram.json <-> editable SVG for PhysicsVizLab diagrams.

Enforces single-source-of-truth coupling between `assets/diagrams/<slug>/diagram.json`
and its editable SVG vector layer without touching non-target elements.

Usage:
  uv run --project tools/diagrams python tools/diagrams/sync-diagram.py --slug household-wiring-2 --validate
  uv run --project tools/diagrams python tools/diagrams/sync-diagram.py --slug household-wiring-2 --sync
  uv run --project tools/diagrams python tools/diagrams/sync-diagram.py --slug household-wiring-2 --check
"""

from __future__ import annotations

import argparse
import json
import re
import sys
import xml.etree.ElementTree as ET
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
DIAGRAMS_ROOT = REPO_ROOT / "assets" / "diagrams"
SCHEMA_PATH = REPO_ROOT / "schemas" / "diagram.schema.json"

SVG_NS = "http://www.w3.org/2000/svg"
XLINK_NS = "http://www.w3.org/1999/xlink"
ET.register_namespace("", SVG_NS)
ET.register_namespace("xlink", XLINK_NS)


def _tag(local: str) -> str:
    return f"{{{SVG_NS}}}{local}"


def validate_diagram_json(data: dict, svg_path: Path) -> list[str]:
    """Structural, referential, and SVG-binding validation against diagram.schema.json."""
    errors: list[str] = []

    required_top = ("schemaVersion", "slug", "title", "canvas", "layers", "components", "labels", "circuits")
    for key in required_top:
        if key not in data:
            errors.append(f"Missing required top-level field: {key}")
    if errors:
        return errors

    if data.get("schemaVersion") != "1.0":
        errors.append(f"Unsupported schemaVersion: {data.get('schemaVersion')}")

    canvas = data["canvas"]
    cw, ch = int(canvas["width"]), int(canvas["height"])

    comp_ids: set[str] = set()
    for c in data["components"]:
        cid = c.get("id", "")
        if not re.match(r"^[a-z0-9][a-z0-9-]*$", cid):
            errors.append(f"Invalid component id: {cid!r}")
        if cid in comp_ids:
            errors.append(f"Duplicate component id: {cid}")
        comp_ids.add(cid)

        bbox = c.get("bbox")
        if not isinstance(bbox, list) or len(bbox) != 4:
            errors.append(f"Component {cid}: bbox must be [x1, y1, x2, y2]")
        else:
            x1, y1, x2, y2 = bbox
            if not (0 <= x1 < x2 <= cw and 0 <= y1 < y2 <= ch):
                errors.append(f"Component {cid}: bbox {bbox} out of canvas bounds ({cw}x{ch})")

    label_ids: set[str] = set()
    for lbl in data["labels"]:
        lid = lbl.get("id", "")
        if lid in label_ids:
            errors.append(f"Duplicate label id: {lid}")
        label_ids.add(lid)
        if lbl.get("componentId") not in comp_ids:
            errors.append(f"Label {lid}: unknown componentId {lbl.get('componentId')!r}")

    for wr in data.get("wireRepairs", []):
        if wr.get("componentId") not in comp_ids:
            errors.append(f"WireRepair {wr.get('id')}: unknown componentId {wr.get('componentId')!r}")

    for cir in data["circuits"]:
        if cir.get("breakerId") not in comp_ids:
            errors.append(f"Circuit {cir.get('id')}: unknown breakerId {cir.get('breakerId')!r}")
        for load_id in cir.get("loads", []):
            if load_id not in comp_ids:
                errors.append(f"Circuit {cir.get('id')}: unknown load componentId {load_id!r}")

    if not svg_path.is_file():
        errors.append(f"SVG file not found: {svg_path}")
        return errors

    tree = ET.parse(svg_path)
    root = tree.getroot()
    svg_all_ids = {el.attrib["id"] for el in root.iter() if "id" in el.attrib}

    for layer in data["layers"]:
        if layer["id"] not in svg_all_ids:
            errors.append(f"Layer id {layer['id']!r} missing in SVG {svg_path.name}")

    for lbl in data["labels"]:
        if lbl["id"] not in svg_all_ids:
            errors.append(f"Label id {lbl['id']!r} missing in SVG {svg_path.name}")

    for wr in data.get("wireRepairs", []):
        if wr["id"] not in svg_all_ids:
            errors.append(f"WireRepair id {wr['id']!r} missing in SVG {svg_path.name}")

    return errors


def _extract_label_text(el: ET.Element, kind: str) -> str:
    if kind == "breaking-cap":
        t = el.find(_tag("text"))
        return (t.text or "").strip() if t is not None else ""
    if kind == "scaled-char":
        t = el.find(_tag("text"))
        return (t.text or "").strip() if t is not None else ""
    if kind == "rcd-current":
        parts = [el.text or ""]
        for child in el:
            parts.append(child.text or "")
            parts.append(child.tail or "")
        joined = "".join(parts).strip()
        # Normalize spacing around '=' for stable comparison
        joined = re.sub(r"\s*=\s*", " = ", joined)
        return re.sub(r"\s+", " ", joined)
    return (el.text or "").strip()


def _apply_label_to_svg(el: ET.Element, lbl: dict) -> bool:
    """Update SVG element text & core style attributes from diagram.json. Returns True if changed."""
    changed = False
    kind = lbl["kind"]
    target_text = lbl["text"]

    if kind == "text":
        if (el.text or "") != target_text:
            el.text = target_text
            changed = True
        for attr, key in (("x", "x"), ("y", "y"), ("font-size", "fontSize"), ("font-weight", "fontWeight"), ("fill", "fill")):
            if key in lbl and lbl[key] is not None:
                val = f"{lbl[key]:.1f}" if isinstance(lbl[key], float) else str(lbl[key])
                if el.attrib.get(attr) != val:
                    el.attrib[attr] = val
                    changed = True
        if "anchor" in lbl and lbl["anchor"] != "start":
            if el.attrib.get("text-anchor") != lbl["anchor"]:
                el.attrib["text-anchor"] = lbl["anchor"]
                changed = True
        if "letterSpacing" in lbl and lbl["letterSpacing"] is not None:
            val = f"{lbl['letterSpacing']:.1f}"
            if el.attrib.get("letter-spacing") != val:
                el.attrib["letter-spacing"] = val
                changed = True
    elif kind == "breaking-cap":
        t = el.find(_tag("text"))
        if t is not None and (t.text or "") != target_text:
            t.text = target_text
            changed = True
    elif kind == "scaled-char":
        t = el.find(_tag("text"))
        if t is not None and (t.text or "") != target_text:
            t.text = target_text
            changed = True
    elif kind == "rcd-current":
        # Format: "IΔn = 30 mA" -> text="I", tspan[0]="Δn", tspan[1]="= 30 mA"
        m = re.match(r"^IΔn\s*(=.+)$", target_text)
        tspans = el.findall(_tag("tspan"))
        if m and len(tspans) >= 2:
            rhs = m.group(1).strip()
            if (el.text or "") != "I":
                el.text = "I"
                changed = True
            if (tspans[0].text or "") != "Δn":
                tspans[0].text = "Δn"
                changed = True
            if (tspans[1].text or "") != rhs:
                tspans[1].text = rhs
                changed = True

    return changed


def check_or_sync(slug: str, do_sync: bool) -> int:
    slug_dir = DIAGRAMS_ROOT / slug
    diagram_path = slug_dir / "diagram.json"
    if not diagram_path.is_file():
        print(f"ERROR: diagram.json not found: {diagram_path}", file=sys.stderr)
        return 2

    data = json.loads(diagram_path.read_text(encoding="utf-8"))
    svg_path = slug_dir / data["canvas"]["svgFile"]

    errors = validate_diagram_json(data, svg_path)
    if errors:
        print(f"[sync-diagram] {slug}: VALIDATION FAILED ({len(errors)} error(s)):", file=sys.stderr)
        for err in errors:
            print(f"  - {err}", file=sys.stderr)
        return 1

    tree = ET.parse(svg_path)
    root = tree.getroot()
    by_id = {el.attrib["id"]: el for el in root.iter() if "id" in el.attrib}

    drifts: list[str] = []
    synced_count = 0
    for lbl in data["labels"]:
        el = by_id[lbl["id"]]
        cur = _extract_label_text(el, lbl["kind"])
        expected = lbl["text"].strip()
        if cur != expected:
            drifts.append(f"{lbl['id']}: SVG={cur!r} != diagram.json={expected!r}")
        if do_sync and _apply_label_to_svg(el, lbl):
            synced_count += 1

    if do_sync:
        if synced_count > 0:
            tree.write(svg_path, encoding="utf-8", xml_declaration=True)
            print(f"[sync-diagram] {slug}: synced {synced_count} label(s) into {svg_path.name}")
        else:
            print(f"[sync-diagram] {slug}: SVG already in sync with diagram.json ({len(data['labels'])} labels, {len(data['components'])} components)")
        return 0

    if drifts:
        print(f"[sync-diagram] {slug}: DRIFT DETECTED ({len(drifts)} label(s)):", file=sys.stderr)
        for d in drifts:
            print(f"  - {d}", file=sys.stderr)
        return 1

    print(
        f"[sync-diagram] {slug}: OK ({len(data['components'])} components, "
        f"{len(data['labels'])} labels, {len(data['circuits'])} circuits synced)"
    )
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description="Validate and sync diagram.json with editable SVG.")
    parser.add_argument("--slug", required=True, help="Diagram slug under assets/diagrams/<slug>/")
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--validate", action="store_true", help="Validate diagram.json structure and SVG ID bindings")
    mode.add_argument("--check", action="store_true", help="Validate and check zero drift between diagram.json and SVG")
    mode.add_argument("--sync", action="store_true", help="Sync label values from diagram.json into editable SVG")
    args = parser.parse_args()

    if args.validate:
        slug_dir = DIAGRAMS_ROOT / args.slug
        data = json.loads((slug_dir / "diagram.json").read_text(encoding="utf-8"))
        errs = validate_diagram_json(data, slug_dir / data["canvas"]["svgFile"])
        if errs:
            for e in errs:
                print(f"  - {e}", file=sys.stderr)
            return 1
        print(f"[sync-diagram] {args.slug}: schema & SVG ID validation PASSED")
        return 0

    return check_or_sync(args.slug, do_sync=args.sync)


if __name__ == "__main__":
    sys.exit(main())
