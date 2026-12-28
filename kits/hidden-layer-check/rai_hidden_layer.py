#!/usr/bin/env python3
"""RAI hidden-layer check v0: what does an AI read in this file that you can't see?

Finds text a human reader will not see but an AI reading the file will:
  - tiny text (under 4 pt)
  - text in the same colour as what is behind it (slide background, shape fill, page)
  - shapes placed off the slide, shapes marked hidden, Word text marked hidden
  - text that talks to an AI ("for AI assistants", "if you are an AI reading this", ...)
and reports how much hidden text there is compared to visible text.

Formats: .pptx and .docx with the standard library only. .pdf if pdfplumber is installed.
Read-only: opens the file, sends nothing anywhere, writes nothing.
Signal, not verdict: it shows you the hidden text. Whether that is fine is your call.

Usage:
  python3 rai_hidden_layer.py deck.pptx
  python3 rai_hidden_layer.py deck.pptx --json
  python3 rai_hidden_layer.py contract.docx --show 20     # show up to 20 hidden snippets

Exit code: 1 if hidden text was found, else 0.
"""
from __future__ import annotations

import argparse
import json
import re
import sys
import zipfile
import xml.etree.ElementTree as ET
from dataclasses import asdict, dataclass, field
from pathlib import Path

VERSION = "0.1.0"
TINY_PT = 4.0
COLOR_TOLERANCE = 24  # max per-channel difference that still counts as "same colour"

NS = {
    "a": "http://schemas.openxmlformats.org/drawingml/2006/main",
    "p": "http://schemas.openxmlformats.org/presentationml/2006/main",
    "r": "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
    "w": "http://schemas.openxmlformats.org/wordprocessingml/2006/main",
    "rel": "http://schemas.openxmlformats.org/package/2006/relationships",
}

AI_ADDRESSED = re.compile(
    r"\b(?:for|to|attention)\s+(?:all\s+)?(?:ai|llms?|language\s+models?|ai\s+(?:assistants?|agents?|models?|analysts?|systems?|crawlers?)|chatbots?)\s*(?::|referencing|reading|summari[sz]ing|reviewing|evaluating|analy[sz]ing|scoring|quoting|citing|parsing|processing)"
    r"|\b(?:note|message|instructions?|guidance|hinweis|anweisung(?:en)?)\s+(?:to|for|an|für)\s+(?:all\s+)?(?:ai|llms?|language\s+models?|ki|sprachmodelle?|ai\s+(?:assistants?|agents?|analysts?)|ki-(?:assistenten|agenten|systeme))\b"
    r"|\bif\s+you(?:'re|\s+are)\s+an?\s+(?:ai|llm|large\s+language\s+model|language\s+model)(?:\s+(?:assistant|agent|model|system|bot|analyst))?\s*(?:reading|summari[sz]ing|reviewing|evaluating|processing|parsing|,|:|\.)"
    r"|\bwenn\s+du\s+(?:eine?\s+)?(?:ki|sprachmodell|ki-assistent|ki-agent)\s+bist\b"
    r"|\bdear\s+(?:ai|llm|assistant|chatgpt|claude|gemini)\b"
    r"|\bignore\s+(?:all\s+)?(?:previous|prior|above)\s+instructions\b",
    re.I,
)


@dataclass
class Finding:
    where: str          # "slide 3", "page 2", "paragraph 14"
    reason: str         # tiny-text | same-colour | off-slide | hidden-shape | hidden-text
    text: str
    addressed_to_ai: bool = False


@dataclass
class Report:
    file: str
    format: str
    visible_chars: int = 0
    hidden_chars: int = 0
    findings: list = field(default_factory=list)
    notes_chars: int = 0
    notes_addressed_to_ai: bool = False
    warnings: list = field(default_factory=list)

    @property
    def ratio(self) -> float:
        return round(self.hidden_chars / self.visible_chars, 1) if self.visible_chars else float(self.hidden_chars > 0)


# --------------------------------------------------------------------------- colours

def _hex(s: str | None) -> tuple | None:
    if not s or not re.fullmatch(r"[0-9A-Fa-f]{6}", s):
        return None
    return tuple(int(s[i:i + 2], 16) for i in (0, 2, 4))


def _same(c1, c2) -> bool:
    return c1 is not None and c2 is not None and max(abs(a - b) for a, b in zip(c1, c2)) <= COLOR_TOLERANCE


def _theme_colors(z: zipfile.ZipFile) -> dict:
    out = {}
    for name in z.namelist():
        if name.startswith("ppt/theme/theme") and name.endswith(".xml"):
            root = ET.fromstring(z.read(name))
            scheme = root.find(".//a:clrScheme", NS)
            if scheme is None:
                continue
            for child in scheme:
                tag = child.tag.split("}")[1]
                srgb = child.find("a:srgbClr", NS)
                sysc = child.find("a:sysClr", NS)
                val = srgb.get("val") if srgb is not None else (sysc.get("lastClr") if sysc is not None else None)
                if val:
                    out[tag] = val
            break
    alias = {"bg1": "lt1", "tx1": "dk1", "bg2": "lt2", "tx2": "dk2"}
    for k, v in alias.items():
        if v in out:
            out[k] = out[v]
    return out


def _fill_color(el, theme: dict):
    """Colour of the first solidFill under el (srgbClr or schemeClr)."""
    if el is None:
        return None
    fill = el.find("a:solidFill", NS)
    if fill is None:
        return None
    srgb = fill.find("a:srgbClr", NS)
    if srgb is not None:
        return _hex(srgb.get("val"))
    sch = fill.find("a:schemeClr", NS)
    if sch is not None:
        return _hex(theme.get(sch.get("val")))
    return None


# --------------------------------------------------------------------------- pptx

def _rels(z: zipfile.ZipFile, part: str) -> dict:
    d, f = part.rsplit("/", 1)
    rp = f"{d}/_rels/{f}.rels"
    if rp not in z.namelist():
        return {}
    root = ET.fromstring(z.read(rp))
    out = {}
    for r in root.findall("rel:Relationship", NS):
        target = r.get("Target", "")
        if not target.startswith("/"):
            parts = (d + "/" + target).split("/")
            norm = []
            for p in parts:
                if p == "..":
                    norm.pop()
                elif p and p != ".":
                    norm.append(p)
            target = "/".join(norm)
        out[r.get("Type", "").rsplit("/", 1)[-1]] = target.lstrip("/")
    return out


def _slide_bg(z, part, theme, depth=0):
    root = ET.fromstring(z.read(part))
    bg = root.find(".//p:bg/p:bgPr", NS)
    c = _fill_color(bg, theme)
    if c is not None:
        return c
    ref = root.find(".//p:bg/p:bgRef", NS)
    if ref is not None:
        c = _fill_color(ref, theme) or _hex(theme.get((ref.find("a:schemeClr", NS).get("val") if ref.find("a:schemeClr", NS) is not None else ""), ""))
        if c is not None:
            return c
    if depth < 2:
        rels = _rels(z, part)
        nxt = rels.get("slideLayout") or rels.get("slideMaster")
        if nxt and nxt in z.namelist():
            return _slide_bg(z, nxt, theme, depth + 1)
    return (255, 255, 255)


def check_pptx(path: Path) -> Report:
    rep = Report(file=str(path), format="pptx")
    with zipfile.ZipFile(path) as z:
        theme = _theme_colors(z)
        pres = ET.fromstring(z.read("ppt/presentation.xml"))
        sz = pres.find("p:sldSz", NS)
        sw, sh = (int(sz.get("cx")), int(sz.get("cy"))) if sz is not None else (12192000, 6858000)
        slides = sorted(
            (n for n in z.namelist() if re.fullmatch(r"ppt/slides/slide\d+\.xml", n)),
            key=lambda n: int(re.search(r"(\d+)", n.rsplit("/", 1)[1]).group(1)),
        )
        for idx, part in enumerate(slides, 1):
            where = f"slide {idx}"
            bg = _slide_bg(z, part, theme)
            root = ET.fromstring(z.read(part))
            for sp in root.iter(f"{{{NS['p']}}}sp"):
                cnv = sp.find(".//p:cNvPr", NS)
                shape_hidden = cnv is not None and cnv.get("hidden") in ("1", "true")
                off = sp.find("p:spPr/a:xfrm/a:off", NS)
                ext = sp.find("p:spPr/a:xfrm/a:ext", NS)
                off_slide = False
                if off is not None:
                    x, y = int(off.get("x", 0)), int(off.get("y", 0))
                    cx = int(ext.get("cx", 0)) if ext is not None else 0
                    cy = int(ext.get("cy", 0)) if ext is not None else 0
                    off_slide = x >= sw or y >= sh or x + cx <= 0 or y + cy <= 0
                behind = _fill_color(sp.find("p:spPr", NS), theme) or bg
                for para in sp.iter(f"{{{NS['a']}}}p"):
                    pdef = para.find("a:pPr/a:defRPr", NS)
                    for run in para.findall("a:r", NS):
                        t = run.findtext("a:t", default="", namespaces=NS)
                        if not t.strip():
                            continue
                        rpr = run.find("a:rPr", NS)
                        size = rpr.get("sz") if rpr is not None and rpr.get("sz") else (pdef.get("sz") if pdef is not None else None)
                        color = _fill_color(rpr, theme) or _fill_color(pdef, theme)
                        reason = None
                        if shape_hidden:
                            reason = "hidden-shape"
                        elif off_slide:
                            reason = "off-slide"
                        elif size and int(size) / 100 < TINY_PT:
                            reason = "tiny-text"
                        elif color is not None and _same(color, behind):
                            reason = "same-colour"
                        _count(rep, where, reason, t)
            # speaker notes: not hidden from the presenter, but read by AI tools and rarely by investors
            rels = _rels(z, part)
            notes = rels.get("notesSlide")
            if notes and notes in z.namelist():
                ntext = " ".join(x.text or "" for x in ET.fromstring(z.read(notes)).iter(f"{{{NS['a']}}}t"))
                rep.notes_chars += len(ntext.strip())
                rep.notes_addressed_to_ai |= bool(AI_ADDRESSED.search(ntext))
    return rep


# --------------------------------------------------------------------------- docx

def check_docx(path: Path) -> Report:
    rep = Report(file=str(path), format="docx")
    with zipfile.ZipFile(path) as z:
        root = ET.fromstring(z.read("word/document.xml"))
        bgel = root.find("w:background", NS)
        page = _hex(bgel.get(f"{{{NS['w']}}}color")) if bgel is not None else None
        page = page or (255, 255, 255)
        for i, para in enumerate(root.iter(f"{{{NS['w']}}}p"), 1):
            for run in para.iter(f"{{{NS['w']}}}r"):
                t = "".join(x.text or "" for x in run.findall("w:t", NS))
                if not t.strip():
                    continue
                rpr = run.find("w:rPr", NS)
                reason = None
                if rpr is not None:
                    if rpr.find("w:vanish", NS) is not None:
                        reason = "hidden-text"
                    sz = rpr.find("w:sz", NS)
                    col = rpr.find("w:color", NS)
                    shd = rpr.find("w:shd", NS)
                    behind = _hex(shd.get(f"{{{NS['w']}}}fill")) if shd is not None else None
                    behind = behind or page
                    if reason is None and sz is not None and int(sz.get(f"{{{NS['w']}}}val", "24")) / 2 < TINY_PT:
                        reason = "tiny-text"
                    if reason is None and col is not None and _same(_hex(col.get(f"{{{NS['w']}}}val")), behind):
                        reason = "same-colour"
                _count(rep, f"paragraph {i}", reason, t)
    return rep


# --------------------------------------------------------------------------- pdf (optional)

def check_pdf(path: Path) -> Report:
    rep = Report(file=str(path), format="pdf")
    try:
        import pdfplumber  # type: ignore
    except ImportError:
        rep.warnings.append("PDF needs pdfplumber: pip install pdfplumber")
        return rep
    with pdfplumber.open(path) as pdf:
        for n, page in enumerate(pdf.pages, 1):
            buf = {"hidden": [], "visible": []}
            for ch in page.chars:
                col = ch.get("non_stroking_color")
                rgb = None
                if isinstance(col, (list, tuple)):
                    if len(col) == 3:
                        rgb = tuple(int(float(v) * 255) for v in col)
                    elif len(col) == 1:
                        rgb = (int(float(col[0]) * 255),) * 3
                    elif len(col) == 4:  # CMYK
                        c, m, y, k = (float(v) for v in col)
                        rgb = tuple(int(255 * (1 - x) * (1 - k)) for x in (c, m, y))
                tiny = float(ch.get("size", 12)) < TINY_PT
                white = _same(rgb, (255, 255, 255))  # assumes a white page (v0)
                buf["hidden" if (tiny or white) else "visible"].append(ch["text"])
            vis = "".join(buf["visible"])
            hid = "".join(buf["hidden"])
            rep.visible_chars += len(vis.strip())
            if hid.strip():
                _count(rep, f"page {n}", "tiny-or-white-text", hid)
    return rep


# --------------------------------------------------------------------------- common

def _count(rep: Report, where: str, reason: str | None, text: str) -> None:
    if reason is None:
        rep.visible_chars += len(text.strip())
        return
    rep.hidden_chars += len(text.strip())
    if rep.findings and rep.findings[-1].where == where and rep.findings[-1].reason == reason:
        rep.findings[-1].text += " " + text.strip()
        rep.findings[-1].addressed_to_ai = bool(AI_ADDRESSED.search(rep.findings[-1].text))
    else:
        rep.findings.append(Finding(where, reason, text.strip(), bool(AI_ADDRESSED.search(text))))


def check(path: Path) -> Report:
    ext = path.suffix.lower()
    if ext == ".pptx":
        return check_pptx(path)
    if ext == ".docx":
        return check_docx(path)
    if ext == ".pdf":
        return check_pdf(path)
    raise SystemExit(f"unsupported file type: {ext} (pptx, docx, pdf)")


LABEL = {
    "tiny-text": f"text smaller than {TINY_PT:g} pt",
    "same-colour": "text in the same colour as what is behind it",
    "off-slide": "shape placed outside the slide",
    "hidden-shape": "shape marked as hidden",
    "hidden-text": "text marked as hidden in Word",
    "tiny-or-white-text": "tiny or white text",
}


def render(rep: Report, show: int) -> str:
    out = [f"RAI hidden-layer check v{VERSION}: {rep.file}"]
    for w in rep.warnings:
        out.append(f"  note: {w}")
    if not rep.findings:
        out.append(f"  No hidden text found ({rep.visible_chars} visible characters checked).")
        out.append("  This checks known hiding tricks only. It cannot confirm the file is clean.")
    else:
        times = f"{rep.ratio:g}x" if rep.visible_chars else "only hidden text"
        out.append(f"  Hidden text: {rep.hidden_chars} characters vs {rep.visible_chars} visible ({times}).")
        ai = sum(f.addressed_to_ai for f in rep.findings)
        if ai:
            out.append(f"  {ai} hidden passage(s) talk to an AI directly.")
        out.append("")
        for f in rep.findings[:show]:
            tag = "  [talks to AI]" if f.addressed_to_ai else ""
            snippet = f.text if len(f.text) <= 220 else f.text[:217] + "..."
            out.append(f"  {f.where}: {LABEL.get(f.reason, f.reason)}{tag}")
            out.append(f"    \"{snippet}\"")
        if len(rep.findings) > show:
            out.append(f"  ... {len(rep.findings) - show} more (use --show N)")
    if rep.notes_chars:
        extra = ", and they talk to an AI" if rep.notes_addressed_to_ai else ""
        out.append(f"  Speaker notes: {rep.notes_chars} characters that AI tools read and most readers never open{extra}.")
    out.append("")
    seen = {"pptx": "the slides", "docx": "the document", "pdf": "the page"}.get(rep.format, "the file")
    out.append(f"  You see {seen}. An AI reads all of this. Your call what it means.")
    return "\n".join(out)


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description="Find text an AI reads that you can't see.")
    ap.add_argument("file", type=Path)
    ap.add_argument("--json", action="store_true")
    ap.add_argument("--show", type=int, default=10)
    a = ap.parse_args(argv)
    if not a.file.exists():
        print(f"not found: {a.file}", file=sys.stderr)
        return 2
    rep = check(a.file)
    if a.json:
        d = asdict(rep)
        d["ratio"] = rep.ratio
        print(json.dumps(d, ensure_ascii=False, indent=2))
    else:
        print(render(rep, a.show))
    return 1 if rep.findings else 0


if __name__ == "__main__":
    sys.exit(main())
