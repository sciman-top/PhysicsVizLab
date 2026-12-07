#!/usr/bin/env python3
"""
Reusable Markdown -> publication-grade Chinese teaching review .docx builder.

Pipeline:
  1. Optional Pillow figure crop / side-by-side composer (`--figs-spec`)
  2. Pandoc conversion (preserves LaTeX math as native Word OMML equations)
  3. Zero-dependency OOXML post-processing:
     - A4 margins, Microsoft YaHei typography, clean heading bars
     - Styled tables (fixed widths, dark header repeat, zebra rows, cantSplit)
     - Unified amber callout cards for science-boundary blockquotes
     - Centered images bound (`keepNext`) with captions
     - First-page-suppressed header & native PAGE/NUMPAGES footer
     - Preserves unprefixed default OPC namespaces in `[Content_Types].xml`
       and `word/_rels/document.xml.rels` (required by Word & LibreOffice)
  4. Optional LibreOffice headless PDF verification (`--verify-pdf`)
"""
from __future__ import annotations

import argparse
import json
import re
import shutil
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path
import xml.etree.ElementTree as ET

W_NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
R_NS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
WP_NS = "http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"
A_NS = "http://schemas.openxmlformats.org/drawingml/2006/main"
PIC_NS = "http://schemas.openxmlformats.org/drawingml/2006/picture"

NS_MAP = {
    "w": W_NS,
    "r": R_NS,
    "wp": WP_NS,
    "a": A_NS,
    "pic": PIC_NS,
    "m": "http://schemas.openxmlformats.org/officeDocument/2006/math",
    "o": "urn:schemas-microsoft-com:office:office",
    "v": "urn:schemas-microsoft-com:vml",
    "w10": "urn:schemas-microsoft-com:office:word",
    "mc": "http://schemas.openxmlformats.org/markup-compatibility/2006",
    "w14": "http://schemas.microsoft.com/office/word/2010/wordml",
    "w15": "http://schemas.microsoft.com/office/word/2012/wordml",
}
for _prefix, _uri in NS_MAP.items():
    ET.register_namespace(_prefix, _uri)


def qn(tag: str) -> str:
    prefix, local = tag.split(":")
    return f"{{{NS_MAP[prefix]}}}{local}"


def ensure_child(parent: ET.Element, tag: str, insert_first: bool = False) -> ET.Element:
    el = parent.find(qn(tag))
    if el is None:
        el = ET.Element(qn(tag))
        if insert_first:
            parent.insert(0, el)
        else:
            parent.append(el)
    return el


def set_rfonts(rPr: ET.Element, east_asia: str = "Microsoft YaHei", ascii_font: str = "Microsoft YaHei") -> None:
    rf = ensure_child(rPr, "w:rFonts", insert_first=True)
    rf.set(qn("w:ascii"), ascii_font)
    rf.set(qn("w:hAnsi"), ascii_font)
    rf.set(qn("w:eastAsia"), east_asia)
    rf.set(qn("w:cs"), ascii_font)


def compose_figures(spec_path: Path, shots_dir: Path, figs_dir: Path) -> None:
    from PIL import Image, ImageDraw, ImageFont

    spec = json.loads(spec_path.read_text(encoding="utf-8"))
    figs_dir.mkdir(parents=True, exist_ok=True)

    def load_font(size: int, bold: bool = False):
        candidates = [
            r"C:\Windows\Fonts\msyhbd.ttc" if bold else r"C:\Windows\Fonts\msyh.ttc",
            r"C:\Windows\Fonts\simhei.ttf",
            r"C:\Windows\Fonts\arial.ttf",
        ]
        for p in candidates:
            if Path(p).exists():
                return ImageFont.truetype(p, size)
        return ImageFont.load_default()

    font = load_font(28, bold=True)

    for item in spec.get("figures", []):
        kind = item["type"]
        crop = item.get("crop", [0.0, 0.0, 1.0, 1.0])
        if kind == "single":
            im = Image.open(shots_dir / item["src"]).convert("RGB")
            w, h = im.size
            im = im.crop((int(w * crop[0]), int(h * crop[1]), int(w * crop[2]), int(h * crop[3])))
            max_w = int(item.get("maxWidth", 1800))
            if im.width > max_w:
                im = im.resize((max_w, int(im.height * (max_w / im.width))), Image.Resampling.LANCZOS)
            im.save(figs_dir / item["dst"], "PNG", optimize=True)
        elif kind == "side_by_side":
            panel_w = int(item.get("panelWidth", 1000))

            def prep(src_name: str):
                im = Image.open(shots_dir / src_name).convert("RGB")
                w, h = im.size
                c = im.crop((int(w * crop[0]), int(h * crop[1]), int(w * crop[2]), int(h * crop[3])))
                return c.resize((panel_w, int(c.height * (panel_w / c.width))), Image.Resampling.LANCZOS)

            pl = prep(item["leftSrc"])
            pr = prep(item["rightSrc"])
            ph = min(pl.height, pr.height)
            pad, gap, header_h = 24, 28, 56
            canvas = Image.new("RGB", (pad * 2 + panel_w * 2 + gap, pad * 2 + header_h + ph), (247, 249, 252))
            draw = ImageDraw.Draw(canvas)
            for idx, (panel, title, accent) in enumerate([
                (pl, item["leftTitle"], (30, 96, 168)),
                (pr, item["rightTitle"], (192, 57, 43)),
            ]):
                x0, y0 = pad + idx * (panel_w + gap), pad
                draw.rectangle([x0, y0, x0 + panel_w, y0 + header_h], fill=accent)
                bbox = draw.textbbox((0, 0), title, font=font)
                tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]
                draw.text((x0 + (panel_w - tw) // 2, y0 + (header_h - th) // 2 - 4), title, fill=(255, 255, 255), font=font)
                canvas.paste(panel.crop((0, 0, panel_w, ph)), (x0, y0 + header_h))
                draw.rectangle([x0, y0, x0 + panel_w - 1, y0 + header_h + ph - 1], outline=(203, 213, 225), width=2)
            canvas.save(figs_dir / item["dst"], "PNG", optimize=True)
        else:
            raise ValueError(f"Unsupported figure type: {kind}")


def style_paragraph_in_styles(styles_root: ET.Element, style_id: str, **cfg) -> None:
    target = next((st for st in styles_root.findall(qn("w:style")) if st.get(qn("w:styleId")) == style_id), None)
    if target is None:
        return
    pPr = ensure_child(target, "w:pPr")
    rPr = ensure_child(target, "w:rPr")

    if "font" in cfg:
        set_rfonts(rPr, east_asia=cfg["font"], ascii_font=cfg["font"])
    if "size_half_pt" in cfg:
        for t in ("w:sz", "w:szCs"):
            ensure_child(rPr, t).set(qn("w:val"), str(cfg["size_half_pt"]))
    if "color" in cfg:
        ensure_child(rPr, "w:color").set(qn("w:val"), cfg["color"])
    if "bold" in cfg:
        if cfg["bold"]:
            ensure_child(rPr, "w:b")
            ensure_child(rPr, "w:bCs")
        else:
            for t in ("w:b", "w:bCs"):
                el = rPr.find(qn(t))
                if el is not None:
                    rPr.remove(el)
    if "italic" in cfg:
        if cfg["italic"]:
            ensure_child(rPr, "w:i")
            ensure_child(rPr, "w:iCs")
        else:
            for t in ("w:i", "w:iCs"):
                el = rPr.find(qn(t))
                if el is not None:
                    rPr.remove(el)
    if any(k in cfg for k in ("before", "after", "line")):
        sp = ensure_child(pPr, "w:spacing")
        if "before" in cfg:
            sp.set(qn("w:before"), str(cfg["before"]))
        if "after" in cfg:
            sp.set(qn("w:after"), str(cfg["after"]))
        if "line" in cfg:
            sp.set(qn("w:line"), str(cfg["line"]))
            sp.set(qn("w:lineRule"), "auto")
    if "align" in cfg:
        ensure_child(pPr, "w:jc").set(qn("w:val"), cfg["align"])
    if cfg.get("keep_next"):
        ensure_child(pPr, "w:keepNext")
        ensure_child(pPr, "w:keepLines")
    if "shd" in cfg:
        shd = ensure_child(pPr, "w:shd")
        shd.set(qn("w:val"), "clear")
        shd.set(qn("w:color"), "auto")
        shd.set(qn("w:fill"), cfg["shd"])
    if "borders" in cfg:
        pbdr = ensure_child(pPr, "w:pBdr")
        for child in list(pbdr):
            pbdr.remove(child)
        for side, attrs in cfg["borders"].items():
            b = ET.SubElement(pbdr, qn(f"w:{side}"))
            for k, v in attrs.items():
                b.set(qn(f"w:{k}"), str(v))
    if "ind" in cfg:
        ind = ensure_child(pPr, "w:ind")
        for k, v in cfg["ind"].items():
            ind.set(qn(f"w:{k}"), str(v))


def patch_styles(styles_xml: bytes) -> bytes:
    root = ET.fromstring(styles_xml)
    doc_def = root.find(qn("w:docDefaults"))
    if doc_def is not None:
        rpr = ensure_child(ensure_child(doc_def, "w:rPrDefault"), "w:rPr")
        set_rfonts(rpr, "Microsoft YaHei", "Microsoft YaHei")
        for t in ("w:sz", "w:szCs"):
            ensure_child(rpr, t).set(qn("w:val"), "21")
        ensure_child(rpr, "w:color").set(qn("w:val"), "1F2937")
        sp = ensure_child(ensure_child(ensure_child(doc_def, "w:pPrDefault"), "w:pPr"), "w:spacing")
        sp.set(qn("w:after"), "80")
        sp.set(qn("w:line"), "308")
        sp.set(qn("w:lineRule"), "auto")

    for sid in ("Normal", "BodyText", "FirstParagraph"):
        style_paragraph_in_styles(root, sid, font="Microsoft YaHei", size_half_pt=21, color="1F2937", before=0, after=80, line=308, align="both")
    style_paragraph_in_styles(root, "Compact", font="Microsoft YaHei", size_half_pt=21, color="1F2937", before=0, after=50, line=300, align="both")
    style_paragraph_in_styles(root, "Title", font="Microsoft YaHei", size_half_pt=30, color="0F2942", bold=True, before=20, after=80, line=280, align="center", keep_next=True)
    style_paragraph_in_styles(
        root, "Subtitle", font="Microsoft YaHei", size_half_pt=20, color="475569", bold=False, italic=False,
        before=0, after=170, line=270, align="center",
        borders={"bottom": {"val": "single", "sz": 8, "space": 6, "color": "CBD5E1"}},
    )
    style_paragraph_in_styles(
        root, "Heading2", font="Microsoft YaHei", size_half_pt=27, color="0F2942", bold=True,
        before=200, after=110, line=285, align="left", keep_next=True, shd="EEF4FA",
        borders={
            "left": {"val": "single", "sz": 28, "space": 8, "color": "1E60A8"},
            "top": {"val": "single", "sz": 4, "space": 4, "color": "EEF4FA"},
            "bottom": {"val": "single", "sz": 4, "space": 4, "color": "D6E3F0"},
            "right": {"val": "single", "sz": 4, "space": 6, "color": "EEF4FA"},
        },
    )
    style_paragraph_in_styles(root, "Heading3", font="Microsoft YaHei", size_half_pt=22, color="1E4E79", bold=True, before=130, after=65, line=285, align="left", keep_next=True)
    for cap_id in ("ImageCaption", "Caption", "CaptionedFigure"):
        style_paragraph_in_styles(root, cap_id, font="Microsoft YaHei", size_half_pt=18, color="4B5563", italic=False, before=40, after=180, line=280, align="center")

    for st in root.findall(qn("w:style")):
        if st.get(qn("w:styleId")) == "VerbatimChar":
            rPr = ensure_child(st, "w:rPr")
            set_rfonts(rPr, "Microsoft YaHei", "Consolas")
            for t in ("w:sz", "w:szCs"):
                ensure_child(rPr, t).set(qn("w:val"), "19")
            ensure_child(rPr, "w:color").set(qn("w:val"), "1E4E79")
            shd = ensure_child(rPr, "w:shd")
            shd.set(qn("w:val"), "clear")
            shd.set(qn("w:color"), "auto")
            shd.set(qn("w:fill"), "EDF2F7")

    return ET.tostring(root, encoding="utf-8", xml_declaration=True)


def set_cell_margins(tcPr: ET.Element, top: int = 75, bottom: int = 75, left: int = 105, right: int = 105) -> None:
    tcMar = ensure_child(tcPr, "w:tcMar")
    for child in list(tcMar):
        tcMar.remove(child)
    for side, val in (("top", top), ("bottom", bottom), ("left", left), ("right", right)):
        el = ET.SubElement(tcMar, qn(f"w:{side}"))
        el.set(qn("w:w"), str(val))
        el.set(qn("w:type"), "dxa")


def style_tables(body: ET.Element) -> None:
    total_w = 9412
    for tbl in body.findall(qn("w:tbl")):
        rows = tbl.findall(qn("w:tr"))
        if not rows:
            continue
        col_count = len(rows[0].findall(qn("w:tc")))
        if col_count == 4:
            col_widths = [1420, 2450, 3142, 2400]
        else:
            each = total_w // max(col_count, 1)
            col_widths = [each] * col_count

        tblPr = ensure_child(tbl, "w:tblPr", insert_first=True)
        tblW = ensure_child(tblPr, "w:tblW")
        tblW.set(qn("w:w"), str(sum(col_widths)))
        tblW.set(qn("w:type"), "dxa")
        ensure_child(tblPr, "w:tblLayout").set(qn("w:type"), "fixed")
        ensure_child(tblPr, "w:jc").set(qn("w:val"), "center")

        tblBorders = ensure_child(tblPr, "w:tblBorders")
        for child in list(tblBorders):
            tblBorders.remove(child)
        for side, (val, sz, color) in {
            "top": ("single", 12, "163A5F"),
            "bottom": ("single", 12, "163A5F"),
            "insideH": ("single", 4, "CBD5E1"),
            "left": ("none", 0, "auto"),
            "right": ("none", 0, "auto"),
            "insideV": ("single", 4, "E2E8F0"),
        }.items():
            el = ET.SubElement(tblBorders, qn(f"w:{side}"))
            el.set(qn("w:val"), val)
            if sz:
                el.set(qn("w:sz"), str(sz))
            el.set(qn("w:space"), "0")
            el.set(qn("w:color"), color)

        tblGrid = tbl.find(qn("w:tblGrid"))
        if tblGrid is not None:
            cols = tblGrid.findall(qn("w:gridCol"))
            if len(cols) == len(col_widths):
                for c, w in zip(cols, col_widths):
                    c.set(qn("w:w"), str(w))

        for r_idx, tr in enumerate(rows):
            trPr = ensure_child(tr, "w:trPr", insert_first=True)
            ensure_child(trPr, "w:cantSplit")
            is_header = r_idx == 0
            if is_header:
                ensure_child(trPr, "w:tblHeader")
            cells = tr.findall(qn("w:tc"))
            for c_idx, tc in enumerate(cells):
                tcPr = ensure_child(tc, "w:tcPr", insert_first=True)
                if len(cells) == len(col_widths):
                    tcW = ensure_child(tcPr, "w:tcW")
                    tcW.set(qn("w:w"), str(col_widths[c_idx]))
                    tcW.set(qn("w:type"), "dxa")
                ensure_child(tcPr, "w:vAlign").set(qn("w:val"), "center")
                set_cell_margins(tcPr)
                shd = ensure_child(tcPr, "w:shd")
                shd.set(qn("w:val"), "clear")
                shd.set(qn("w:color"), "auto")
                shd.set(qn("w:fill"), "163A5F" if is_header else ("F4F7FB" if r_idx % 2 == 0 else "FFFFFF"))
                for p in tc.findall(qn("w:p")):
                    pPr = ensure_child(p, "w:pPr", insert_first=True)
                    sp = ensure_child(pPr, "w:spacing")
                    sp.set(qn("w:before"), "0")
                    sp.set(qn("w:after"), "0")
                    sp.set(qn("w:line"), "260")
                    sp.set(qn("w:lineRule"), "auto")
                    ensure_child(pPr, "w:jc").set(qn("w:val"), "center" if (is_header or c_idx == 0) else "left")
                    for r in p.findall(qn("w:r")):
                        rPr = ensure_child(r, "w:rPr", insert_first=True)
                        set_rfonts(rPr, "Microsoft YaHei", "Microsoft YaHei")
                        for t in ("w:sz", "w:szCs"):
                            ensure_child(rPr, t).set(qn("w:val"), "17")
                        if is_header:
                            ensure_child(rPr, "w:b")
                            ensure_child(rPr, "w:bCs")
                            ensure_child(rPr, "w:color").set(qn("w:val"), "FFFFFF")
                        else:
                            ensure_child(rPr, "w:color").set(qn("w:val"), "1F2937")


def style_images_and_captions(body: ET.Element) -> None:
    max_w, max_h = 5616000, 3600000
    children = list(body)
    for idx, el in enumerate(children):
        if el.tag != qn("w:p"):
            continue
        drawings = el.findall(f".//{qn('w:drawing')}")
        if not drawings:
            continue
        for dr in drawings:
            ext = dr.find(f".//{qn('wp:extent')}")
            if ext is None:
                continue
            cx, cy = int(ext.get("cx", "0")), int(ext.get("cy", "0"))
            if cx <= 0 or cy <= 0:
                continue
            scale = min(max_w / cx, max_h / cy)
            new_cx, new_cy = int(round(cx * scale)), int(round(cy * scale))
            ext.set("cx", str(new_cx))
            ext.set("cy", str(new_cy))
            for aext in dr.findall(f".//{qn('a:ext')}"):
                if int(aext.get("cx", "0")) > 0 and int(aext.get("cy", "0")) > 0:
                    aext.set("cx", str(new_cx))
                    aext.set("cy", str(new_cy))
        pPr = ensure_child(el, "w:pPr", insert_first=True)
        ensure_child(pPr, "w:jc").set(qn("w:val"), "center")
        ensure_child(pPr, "w:keepNext")
        ensure_child(pPr, "w:keepLines")
        sp = ensure_child(pPr, "w:spacing")
        sp.set(qn("w:before"), "140")
        sp.set(qn("w:after"), "60")

        if idx + 1 < len(children) and children[idx + 1].tag == qn("w:p"):
            nxt = children[idx + 1]
            nxt_pPr = nxt.find(qn("w:pPr"))
            pStyle = nxt_pPr.find(qn("w:pStyle")) if nxt_pPr is not None else None
            txt = "".join(nxt.itertext()).strip()
            if (pStyle is not None and "Caption" in pStyle.get(qn("w:val"), "")) or txt.startswith("图 "):
                np = ensure_child(nxt, "w:pPr", insert_first=True)
                ensure_child(np, "w:jc").set(qn("w:val"), "center")
                ensure_child(np, "w:keepLines")
                nsp = ensure_child(np, "w:spacing")
                nsp.set(qn("w:before"), "40")
                nsp.set(qn("w:after"), "200")
                nsp.set(qn("w:line"), "280")
                nsp.set(qn("w:lineRule"), "auto")
                for r in nxt.findall(qn("w:r")):
                    rPr = ensure_child(r, "w:rPr", insert_first=True)
                    set_rfonts(rPr, "Microsoft YaHei", "Microsoft YaHei")
                    for t in ("w:sz", "w:szCs"):
                        ensure_child(rPr, t).set(qn("w:val"), "18")
                    ensure_child(rPr, "w:color").set(qn("w:val"), "4B5563")


def style_callout_cards(body: ET.Element, callout_marker: str = "科学边界提醒") -> None:
    children = list(body)
    groups, cur_group, in_callout = [], [], False

    for el in children:
        if el.tag != qn("w:p"):
            if cur_group:
                groups.append(cur_group)
                cur_group = []
            in_callout = False
            continue
        txt = "".join(el.itertext()).strip()
        pPr = el.find(qn("w:pPr"))
        pStyle = pPr.find(qn("w:pStyle")) if pPr is not None else None
        style_val = pStyle.get(qn("w:val"), "") if pStyle is not None else ""

        if callout_marker in txt and style_val == "BlockText":
            if cur_group:
                groups.append(cur_group)
            cur_group = [el]
            in_callout = True
            continue
        if style_val in ("Heading1", "Heading2", "Heading3", "Title", "Subtitle"):
            if cur_group:
                groups.append(cur_group)
                cur_group = []
            in_callout = False
            continue
        if in_callout:
            has_num = pPr is not None and pPr.find(qn("w:numPr")) is not None
            if has_num or style_val == "BlockText":
                cur_group.append(el)
            else:
                groups.append(cur_group)
                cur_group = []
                in_callout = False

    if cur_group:
        groups.append(cur_group)

    for grp in groups:
        last_idx = len(grp) - 1
        for idx, el in enumerate(grp):
            is_first, is_last = idx == 0, idx == last_idx
            pPr = ensure_child(el, "w:pPr", insert_first=True)
            shd = ensure_child(pPr, "w:shd")
            shd.set(qn("w:val"), "clear")
            shd.set(qn("w:color"), "auto")
            shd.set(qn("w:fill"), "FDF8EE")

            pbdr = ensure_child(pPr, "w:pBdr")
            for child in list(pbdr):
                pbdr.remove(child)
            borders = {
                "left": {"val": "single", "sz": 26, "space": 10, "color": "D97706"},
                "right": {"val": "single", "sz": 4, "space": 8, "color": "F5E1B8"},
                "between": {"val": "none", "sz": 0, "space": 0, "color": "auto"},
                "top": {"val": "single", "sz": 4, "space": 6, "color": "F5E1B8"} if is_first else {"val": "none", "sz": 0, "space": 0, "color": "auto"},
                "bottom": {"val": "single", "sz": 4, "space": 6, "color": "F5E1B8"} if is_last else {"val": "none", "sz": 0, "space": 0, "color": "auto"},
            }
            for side, attrs in borders.items():
                b = ET.SubElement(pbdr, qn(f"w:{side}"))
                for k, v in attrs.items():
                    b.set(qn(f"w:{k}"), str(v))

            sp = ensure_child(pPr, "w:spacing")
            sp.set(qn("w:before"), "30" if is_first else "10")
            sp.set(qn("w:after"), "70" if is_last else "30")
            sp.set(qn("w:line"), "268")
            sp.set(qn("w:lineRule"), "auto")
            ensure_child(pPr, "w:keepLines")
            if not is_last:
                ensure_child(pPr, "w:keepNext")

            ind = ensure_child(pPr, "w:ind")
            if is_first:
                ind.set(qn("w:left"), "180")
                ind.set(qn("w:right"), "160")
                for attr in (qn("w:hanging"), qn("w:firstLine")):
                    if attr in ind.attrib:
                        del ind.attrib[attr]
            else:
                ind.set(qn("w:left"), "460")
                ind.set(qn("w:hanging"), "280")
                ind.set(qn("w:right"), "160")

            for r in el.findall(qn("w:r")):
                rPr = ensure_child(r, "w:rPr", insert_first=True)
                set_rfonts(rPr, "Microsoft YaHei", "Microsoft YaHei")
                sz = "20" if is_first else "19"
                for t in ("w:sz", "w:szCs"):
                    ensure_child(rPr, t).set(qn("w:val"), sz)
                if is_first:
                    ensure_child(rPr, "w:color").set(qn("w:val"), "B45309")
                elif rPr.find(qn("w:color")) is None:
                    ensure_child(rPr, "w:color").set(qn("w:val"), "374151")


def style_footer_note(body: ET.Element) -> None:
    for p in body.findall(qn("w:p")):
        txt = "".join(p.itertext()).strip()
        if txt.startswith("说明："):
            pPr = ensure_child(p, "w:pPr", insert_first=True)
            sp = ensure_child(pPr, "w:spacing")
            sp.set(qn("w:before"), "70")
            sp.set(qn("w:after"), "20")
            pbdr = ensure_child(pPr, "w:pBdr")
            top = ET.SubElement(pbdr, qn("w:top"))
            top.set(qn("w:val"), "single")
            top.set(qn("w:sz"), "4")
            top.set(qn("w:space"), "6")
            top.set(qn("w:color"), "CBD5E1")
            for r in p.findall(qn("w:r")):
                rPr = ensure_child(r, "w:rPr", insert_first=True)
                for t in ("w:sz", "w:szCs"):
                    ensure_child(rPr, t).set(qn("w:val"), "18")
                ensure_child(rPr, "w:color").set(qn("w:val"), "64748B")


def build_header_xml(header_text: str) -> bytes:
    escaped = header_text.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
    return (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        f'<w:hdr xmlns:w="{W_NS}">'
        '<w:p><w:pPr><w:jc w:val="right"/>'
        '<w:pBdr><w:bottom w:val="single" w:sz="4" w:space="4" w:color="CBD5E1"/></w:pBdr>'
        '</w:pPr><w:r><w:rPr>'
        '<w:rFonts w:ascii="Microsoft YaHei" w:hAnsi="Microsoft YaHei" w:eastAsia="Microsoft YaHei"/>'
        '<w:color w:val="64748B"/><w:sz w:val="17"/><w:szCs w:val="17"/>'
        f'</w:rPr><w:t>{escaped}</w:t></w:r></w:p></w:hdr>'
    ).encode("utf-8")


def build_footer_xml() -> bytes:
    rpr = (
        '<w:rPr><w:rFonts w:ascii="Microsoft YaHei" w:hAnsi="Microsoft YaHei" w:eastAsia="Microsoft YaHei"/>'
        '<w:color w:val="64748B"/><w:sz w:val="17"/><w:szCs w:val="17"/></w:rPr>'
    )
    return (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        f'<w:ftr xmlns:w="{W_NS}"><w:p><w:pPr><w:jc w:val="center"/></w:pPr>'
        f'<w:r>{rpr}<w:t xml:space="preserve">第 </w:t></w:r>'
        f'<w:r>{rpr}<w:fldChar w:fldCharType="begin"/></w:r>'
        f'<w:r>{rpr}<w:instrText xml:space="preserve"> PAGE </w:instrText></w:r>'
        f'<w:r>{rpr}<w:fldChar w:fldCharType="separate"/></w:r>'
        f'<w:r>{rpr}<w:t>1</w:t></w:r>'
        f'<w:r>{rpr}<w:fldChar w:fldCharType="end"/></w:r>'
        f'<w:r>{rpr}<w:t xml:space="preserve"> 页 / 共 </w:t></w:r>'
        f'<w:r>{rpr}<w:fldChar w:fldCharType="begin"/></w:r>'
        f'<w:r>{rpr}<w:instrText xml:space="preserve"> NUMPAGES </w:instrText></w:r>'
        f'<w:r>{rpr}<w:fldChar w:fldCharType="separate"/></w:r>'
        f'<w:r>{rpr}<w:t>1</w:t></w:r>'
        f'<w:r>{rpr}<w:fldChar w:fldCharType="end"/></w:r>'
        f'<w:r>{rpr}<w:t xml:space="preserve"> 页</w:t></w:r>'
        '</w:p></w:ftr>'
    ).encode("utf-8")


def polish_docx(src_path: Path, dst_path: Path, header_text: str) -> None:
    with zipfile.ZipFile(src_path, "r") as zin:
        entries = {name: zin.read(name) for name in zin.namelist()}

    entries["word/styles.xml"] = patch_styles(entries["word/styles.xml"])

    # IMPORTANT: OPC XML files MUST keep default unprefixed namespaces (never ns0:)
    rels_text = entries["word/_rels/document.xml.rels"].decode("utf-8")
    existing_ids = set(re.findall(r'Id="(rId\d+)"', rels_text))

    def next_rid(start: int) -> str:
        n = start
        while f"rId{n}" in existing_ids:
            n += 1
        rid = f"rId{n}"
        existing_ids.add(rid)
        return rid

    rid_hdr, rid_hdr_first, rid_ftr = next_rid(900), next_rid(901), next_rid(902)
    new_rels = (
        f'<Relationship Id="{rid_hdr}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header_pvl.xml"/>'
        f'<Relationship Id="{rid_hdr_first}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header_pvl_first.xml"/>'
        f'<Relationship Id="{rid_ftr}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer_pvl.xml"/>'
    )
    entries["word/_rels/document.xml.rels"] = rels_text.replace("</Relationships>", new_rels + "</Relationships>").encode("utf-8")
    entries["word/header_pvl.xml"] = build_header_xml(header_text)
    entries["word/header_pvl_first.xml"] = f'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:hdr xmlns:w="{W_NS}"><w:p/></w:hdr>'.encode("utf-8")
    entries["word/footer_pvl.xml"] = build_footer_xml()

    ct_text = entries["[Content_Types].xml"].decode("utf-8")
    overrides = "".join(
        f'<Override PartName="{part}" ContentType="{ctype}"/>'
        for part, ctype in [
            ("/word/header_pvl.xml", "application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"),
            ("/word/header_pvl_first.xml", "application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"),
            ("/word/footer_pvl.xml", "application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"),
        ]
        if f'PartName="{part}"' not in ct_text
    )
    entries["[Content_Types].xml"] = ct_text.replace("</Types>", overrides + "</Types>").encode("utf-8")

    doc_root = ET.fromstring(entries["word/document.xml"])
    body = doc_root.find(qn("w:body"))
    assert body is not None

    style_tables(body)
    style_images_and_captions(body)
    style_callout_cards(body)
    style_footer_note(body)

    sectPr = body.find(qn("w:sectPr")) or ET.SubElement(body, qn("w:sectPr"))
    for tag in ("w:headerReference", "w:footerReference"):
        for old in list(sectPr.findall(qn(tag))):
            sectPr.remove(old)

    for idx, (tag, kind, rid) in enumerate([
        ("w:headerReference", "default", rid_hdr),
        ("w:headerReference", "first", rid_hdr_first),
        ("w:footerReference", "default", rid_ftr),
        ("w:footerReference", "first", rid_ftr),
    ]):
        ref = ET.Element(qn(tag))
        ref.set(qn("w:type"), kind)
        ref.set(qn("r:id"), rid)
        sectPr.insert(idx, ref)

    pgSz = ensure_child(sectPr, "w:pgSz")
    pgSz.set(qn("w:w"), "11906")
    pgSz.set(qn("w:h"), "16838")

    pgMar = ensure_child(sectPr, "w:pgMar")
    pgMar.set(qn("w:top"), "960")
    pgMar.set(qn("w:bottom"), "960")
    pgMar.set(qn("w:left"), "1247")
    pgMar.set(qn("w:right"), "1247")
    pgMar.set(qn("w:header"), "520")
    pgMar.set(qn("w:footer"), "520")
    pgMar.set(qn("w:gutter"), "0")
    ensure_child(sectPr, "w:titlePg")

    entries["word/document.xml"] = ET.tostring(doc_root, encoding="utf-8", xml_declaration=True)

    dst_path.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(dst_path, "w", zipfile.ZIP_DEFLATED) as zout:
        for name, data in entries.items():
            zout.writestr(name, data)


def verify_with_libreoffice(docx_path: Path, pdf_out_dir: Path) -> Path:
    pdf_out_dir.mkdir(parents=True, exist_ok=True)
    # Copy to ASCII temp filename to avoid Windows soffice CLI encoding quirks
    tmp_docx = pdf_out_dir / "_verify_input.docx"
    shutil.copy2(docx_path, tmp_docx)
    res = subprocess.run(
        ["soffice", "--headless", "--convert-to", "pdf", "--outdir", str(pdf_out_dir), str(tmp_docx)],
        capture_output=True,
        text=True,
    )
    pdf_path = pdf_out_dir / "_verify_input.pdf"
    if res.returncode != 0 or not pdf_path.exists():
        raise RuntimeError(f"LibreOffice verification failed: {res.stdout}\n{res.stderr}")
    return pdf_path


def main() -> int:
    parser = argparse.ArgumentParser(description="Build polished teaching review .docx from Markdown + figures.")
    parser.add_argument("--md", required=True, type=Path, help="Input Markdown file path")
    parser.add_argument("--out", required=True, type=Path, help="Output .docx file path")
    parser.add_argument("--resource-path", required=True, type=Path, help="Directory containing figs/ for Pandoc")
    parser.add_argument("--figs-spec", type=Path, help="Optional JSON spec to crop/compose figures from shots/")
    parser.add_argument("--shots-dir", type=Path, help="Raw screenshots directory (required with --figs-spec)")
    parser.add_argument("--header", default="PhysicsVizLab 初中物理交互动画教研评介", help="Running header text (pages 2+)")
    parser.add_argument("--verify-pdf", type=Path, help="Optional directory to render verification PDF via LibreOffice")
    args = parser.parse_args()

    if args.figs_spec:
        if not args.shots_dir:
            parser.error("--shots-dir is required when --figs-spec is provided")
        compose_figures(args.figs_spec, args.shots_dir, args.resource_path / "figs")

    with tempfile.TemporaryDirectory() as td:
        raw_docx = Path(td) / "raw.docx"
        cmd = [
            "pandoc",
            str(args.md),
            "--from=markdown+tex_math_dollars+pipe_tables+implicit_figures",
            f"--resource-path={args.resource_path}",
            "-o",
            str(raw_docx),
        ]
        res = subprocess.run(cmd, capture_output=True, text=True)
        if res.returncode != 0:
            sys.stderr.write(res.stderr or res.stdout)
            return res.returncode
        polish_docx(raw_docx, args.out, header_text=args.header)

    print(f"[build-review-docx] OK -> {args.out} ({args.out.stat().st_size:,} bytes)")
    if args.verify_pdf:
        pdf = verify_with_libreoffice(args.out, args.verify_pdf)
        print(f"[build-review-docx] LibreOffice PDF verified -> {pdf} ({pdf.stat().st_size:,} bytes)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
