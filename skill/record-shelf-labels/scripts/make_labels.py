#!/usr/bin/env python3
"""Make a printable sheet of QR labels for records (US Letter, 8 per page, 3.75 x 2.5 in).

Usage:
  python3 make_labels.py labels.json labels.pdf
  python3 make_labels.py --check-fonts

labels.json is {"labels": [ {...}, ... ]}. Each label:
  releaseId      int, required      Discogs release ID; the QR code opens https://www.discogs.com/release/<id>
  artist         str, required      Latin script (romanised if needed)
  artistOriginal str               the artist in its original script, if not Latin
  title          str, required      Latin script (romanised if needed)
  titleOriginal  str               the title exactly as Discogs has it, if not Latin
  translation    str               English translation of a non-English title
  year           str|int           the original year (the one the shelf files by)
  pressedYear    str|int           this pressing's year, only if it differs from year
  country        str
  pressing       [str]             e.g. ["Test Pressing", "White Label"]
  note           str               the collector's own note; leave out if none
  labelLine      str               record label and catalog number, as Discogs has them

Prints a JSON summary: pages, fonts used, characters no font could draw, and fields cut short.
Needs reportlab (pip install reportlab). Uses TrueType fonts from ./fonts next to this script
or the system; it never downloads anything.
"""
import json
import os
import re
import sys

try:
    from reportlab.graphics.barcode import qrencoder
    from reportlab.lib.colors import Color, black, white
    from reportlab.lib.pagesizes import letter
    from reportlab.pdfbase import pdfmetrics
    from reportlab.pdfbase.ttfonts import TTFont
    from reportlab.pdfgen import canvas
except ImportError:
    sys.exit("reportlab is missing: run  pip install reportlab  and try again.")

IN = 72.0
PAGE_W, PAGE_H = letter
MARGIN = 0.5 * IN
CELL_W, CELL_H = 3.75 * IN, 2.5 * IN
COLS, ROWS = 2, 4
PER_PAGE = COLS * ROWS
STRIP = 0.18 * IN
PAD = 0.12 * IN
QR = 1.25 * IN
STRIP_TEXT = "Collector's label · not part of the original release"
GREY, MID, LIGHT = Color(0.47, 0.47, 0.47), Color(0.33, 0.33, 0.33), Color(0.6, 0.6, 0.6)

FIELDS = {"releaseId", "artist", "artistOriginal", "title", "titleOriginal", "translation", "year",
          "pressedYear", "country", "pressing", "note", "labelLine"}

# ---------- fonts ----------

HERE = os.path.dirname(os.path.abspath(__file__))
FONT_DIRS = [os.path.join(HERE, "fonts"), os.path.join(HERE, "..", "fonts"),
             "/usr/share/fonts", "/usr/local/share/fonts", os.path.expanduser("~/.fonts"),
             os.path.expanduser("~/.local/share/fonts"), "/Library/Fonts", "/System/Library/Fonts",
             "/System/Library/Fonts/Supplemental", os.path.expanduser("~/Library/Fonts")]
WANT = {
    "regular": ["NotoSans-Regular.ttf", "DejaVuSans.ttf", "LiberationSans-Regular.ttf", "Arial.ttf", "Arial Unicode.ttf"],
    "bold": ["NotoSans-Bold.ttf", "DejaVuSans-Bold.ttf", "LiberationSans-Bold.ttf", "Arial Bold.ttf"],
    "mono": ["DejaVuSansMono.ttf", "LiberationMono-Regular.ttf", "NotoSansMono-Regular.ttf", "Courier New.ttf"],
    "cjk": ["NotoSansJP-Regular.ttf", "ipaexg.ttf", "ipag.ttf", "IPAGothic.ttf", "ipagp.ttf",
            "DroidSansFallbackFull.ttf", "DroidSansFallback.ttf", "wqy-microhei.ttc", "Arial Unicode.ttf"],
}


def font_files():
    found = {}
    for d in FONT_DIRS:
        for root, _, files in os.walk(d):
            for f in files:
                if f.lower().endswith((".ttf", ".ttc")):
                    found.setdefault(f, os.path.join(root, f))
    return found


class Fonts:
    def __init__(self):
        self.files = font_files()
        self.loaded = {}  # name -> TTFont
        self.role = {}
        for role, names in WANT.items():
            for n in names:
                f = self._load(n)
                if f:
                    self.role[role] = f
                    break
        if "regular" not in self.role:
            sys.exit("No usable TrueType text font found (looked for: %s). Put one in a fonts/ folder next to the script."
                     % ", ".join(WANT["regular"]))
        self.role.setdefault("bold", self.role["regular"])
        self.role.setdefault("mono", self.role["regular"])
        self.extra = []  # found by scanning, for characters the main fonts lack
        self.missing = set()

    def _load(self, name):
        if name in self.loaded:
            return self.loaded[name]
        path = self.files.get(name)
        if not path:
            return None
        try:
            f = TTFont(name.rsplit(".", 1)[0], path)  # CFF/OpenType outlines raise here and are skipped
            pdfmetrics.registerFont(f)
        except Exception:
            f = None
        self.loaded[name] = f
        return f

    def chain(self, role):
        out = [self.role[role]]
        for f in [self.role["regular"], self.role.get("cjk")] + self.extra:
            if f and f not in out:
                out.append(f)
        return out

    @staticmethod
    def has(f, ch):
        return ord(ch) in f.face.charToGlyph

    def cover(self, text):
        """Make sure some font can draw every character; scan the system once for the rest."""
        need = {c for c in text if not c.isspace() and not any(self.has(f, c) for f in self.chain("regular"))}
        if not need:
            return
        for name in sorted(self.files):
            if not need:
                break
            f = self._load(name)
            if f and any(self.has(f, c) for c in need):
                self.extra.append(f)
                need = {c for c in need if not self.has(f, c)}
        self.missing |= need

    def runs(self, text, role):
        """Split text into (font, piece) by which font has each character."""
        chain = self.chain(role)
        out = []
        for ch in text:
            f = next((f for f in chain if ch.isspace() or self.has(f, ch)), chain[0])
            if out and out[-1][0] is f:
                out[-1][1] += ch
            else:
                out.append([f, ch])
        return out

    def width(self, text, role, size):
        return sum(pdfmetrics.stringWidth(p, f.fontName, size) for f, p in self.runs(text, role))

    def summary(self):
        s = {r: os.path.basename(self.files[[n for n in self.files if self.loaded.get(n) is f][0]])
             for r, f in self.role.items()}
        if self.extra:
            s["extra"] = [f.fontName for f in self.extra]
        return s


# ---------- text layout ----------

CJK = re.compile(r"[　-ヿ㐀-鿿豈-﫿＀-￯]")


def tokens(text):
    out = []
    for word in re.findall(r"\S+\s*", text):
        if CJK.search(word):
            out += [c for c in word]  # CJK can break between any characters
        else:
            out.append(word)
    return out


class Style:
    def __init__(self, role="regular", size=8.0, color=black, upper=False):
        self.role, self.size, self.color, self.upper = role, size, color, upper


def layout(fonts, runs, width, max_lines):
    """runs: [(text, Style)]. Returns (lines, cut) where each line is [(text, Style)]."""
    items = []
    for text, st in runs:
        text = text.upper() if st.upper else text
        items += [(t, st) for t in tokens(text)]
    lines, line, w = [], [], 0.0
    i = 0
    while i < len(items):
        t, st = items[i]
        tw = fonts.width(t.rstrip(), st.role, st.size)
        if line and w + tw > width:
            lines.append(line)
            line, w = [], 0.0
            if len(lines) == max_lines:
                break
            continue
        if not line and tw > width:  # one word wider than the line: break it by characters
            cut = len(t)
            while cut > 1 and fonts.width(t[:cut], st.role, st.size) > width:
                cut -= 1
            items[i:i + 1] = [(t[:cut], st), (t[cut:], st)]
            continue
        line.append((t, st))
        w += fonts.width(t, st.role, st.size)
        i += 1
    if line and len(lines) < max_lines:
        lines.append(line)
    cut = i < len(items)
    if cut and lines:
        last = [list(r) for r in lines[-1]]
        last[-1][0] = last[-1][0].rstrip()
        def fits():
            return sum(fonts.width(t, s.role, s.size) for t, s in last) + fonts.width("\u2026", last[-1][1].role, last[-1][1].size) <= width
        while last and not fits():
            if len(last[-1][0]) > 1:
                last[-1][0] = last[-1][0][:-1].rstrip()
            else:
                last.pop()
        if last:
            last[-1][0] += "\u2026"
        lines[-1] = [tuple(r) for r in last]
    return lines, cut


def draw_line(c, fonts, x, y, line):
    for text, st in line:
        c.setFillColor(st.color)
        for f, piece in fonts.runs(text, st.role):
            c.setFont(f.fontName, st.size)
            c.drawString(x, y, piece)
            x += pdfmetrics.stringWidth(piece, f.fontName, st.size)


def line_h(line, lead=1.22):
    return max(st.size for _, st in line) * lead


# ---------- one label ----------

def year_text(lab):
    y, p = lab.get("year"), lab.get("pressedYear")
    if y and p and str(p) != str(y):
        return "%s · pressed %s" % (y, p)
    return str(y or p or "")


def facts_runs(lab):
    """Year, country and pressing on one line, with a dot only between parts that are there."""
    parts = []
    if year_text(lab):
        parts.append((year_text(lab), Style("bold", 8)))
    if lab.get("country"):
        parts.append((lab["country"], Style("regular", 8)))
    if lab.get("pressing"):
        parts.append((", ".join(lab["pressing"]), Style("bold", 7.5, upper=True)))
    runs = []
    for i, (text, st) in enumerate(parts):
        last = i == len(parts) - 1
        runs.append(((("\u00b7 " if i else "") + text + ("" if last else " ")), st))
    return runs


def draw_label(c, fonts, x, top, lab, cut_fields):
    # cut-out strip marking the label as added
    c.setFillColor(black)
    c.rect(x, top - CELL_H, STRIP, CELL_H, stroke=0, fill=1)
    c.saveState()
    c.translate(x + STRIP / 2 + 2, top - CELL_H / 2)
    c.rotate(90)
    c.setFillColor(white)
    w = fonts.width(STRIP_TEXT, "regular", 5.5)
    draw_line(c, fonts, -w / 2, 0, [(STRIP_TEXT, Style("regular", 5.5, white))])
    c.restoreState()

    # QR code: one filled path of whole runs of modules, so no seams show between them
    url = "https://www.discogs.com/release/%d" % lab["releaseId"]
    q = qrencoder.QRCode(None, qrencoder.QRErrorCorrectLevel.M)
    q.addData(url)
    q.make()
    n = q.getModuleCount()
    border = 2
    m = QR / (n + 2 * border)
    qx, qtop = x + STRIP + PAD, top - PAD
    path = c.beginPath()
    for r, row in enumerate(q.modules):
        col = 0
        while col < n:
            if row[col]:
                start = col
                while col < n and row[col]:
                    col += 1
                # a hair taller than a module, so rows overlap instead of leaving hairlines
                path.rect(qx + (border + start) * m, qtop - (border + r + 1) * m, (col - start) * m, m * 1.04)
            else:
                col += 1
    c.setFillColor(black)
    c.drawPath(path, stroke=0, fill=1, fillMode=1)  # non-zero, so the overlaps stay black

    tx = x + STRIP + PAD + QR + PAD
    tw = x + CELL_W - PAD - tx
    bottom = top - CELL_H + PAD

    # bottom block: note line, then label and catalog number
    # Discogs uses "none" as a placeholder for a missing catalog number: leave it off
    label_text = re.sub(r"\s+none$", "", lab.get("labelLine", ""))
    label_line, label_cut = layout(fonts, [(label_text, Style("mono", 6.5, GREY))], tw, 2)
    if label_cut:
        cut_fields.append("labelLine")
    note_lines, note_cut = layout(fonts, [("Note  ", Style("regular", 6.5, LIGHT)), (lab.get("note", ""), Style("regular", 8))], tw, 4)
    if note_cut:
        cut_fields.append("note")
    y = bottom
    if label_line and label_text:
        for ln in reversed(label_line):  # drawn bottom-up, like the note
            draw_line(c, fonts, tx, y + 1.5, ln)
            y += line_h(ln, 1.3)
        y += 3
    c.setStrokeColor(Color(0.6, 0.6, 0.6))
    c.setLineWidth(0.6)
    c.line(tx, y, tx + tw, y)
    y += 2.5
    for ln in reversed(note_lines):
        draw_line(c, fonts, tx, y, ln)
        y += line_h(ln)
    floor = y + 3

    # top block, cut to the space left
    blocks = [
        ("artist", [(lab["artist"], Style("bold", 10))], 3, 0),
        ("artistOriginal", [(lab.get("artistOriginal", ""), Style("regular", 7.5, MID))], 1, 0),
        ("title", [(lab["title"], Style("regular", 9.5))], 3, 2),
        ("titleOriginal", [(lab.get("titleOriginal", ""), Style("regular", 7.5, MID))], 2, 0),
        ("translation", [("Translation: " + lab["translation"] if lab.get("translation") else "", Style("regular", 7.5, MID))], 2, 2),
        ("year", facts_runs(lab), 2, 4),
    ]
    # the year/country line must always print: keep room for it while the blocks above are laid out
    facts, _ = layout(fonts, blocks[-1][1], tw, blocks[-1][2])
    reserve = sum(line_h(l) for l in facts) + blocks[-1][3] if facts else 0
    y = top - PAD
    for name, runs, max_lines, gap in blocks:
        if not "".join(t for t, _ in runs).strip(" ·"):
            continue
        limit = floor if name == "year" else floor + reserve
        lines, cut = layout(fonts, runs, tw, max_lines)
        room = 0
        for ln in lines:
            if y - gap - sum(line_h(l) for l in lines[:room + 1]) < limit:
                break
            room += 1
        if room < len(lines):
            if room == 0:  # no room at all: leave the block out, and its gap with it
                cut_fields.append(name)
                continue
            lines, _ = layout(fonts, runs, tw, room)
            cut = True
        y -= gap
        for ln in lines:
            draw_line(c, fonts, tx, y - max(st.size for _, st in ln) * 0.95, ln)
            y -= line_h(ln)
        if cut:
            cut_fields.append(name)


# ---------- sheet ----------

def check(labels):
    if not isinstance(labels, list) or not labels:
        sys.exit('labels.json must be {"labels": [ ... ]} with at least one label.')
    for n, lab in enumerate(labels, 1):
        bad = set(lab) - FIELDS
        if bad:
            sys.exit("Label %d has unknown fields: %s" % (n, ", ".join(sorted(bad))))
        if not isinstance(lab.get("releaseId"), int) or lab["releaseId"] <= 0:
            sys.exit("Label %d needs releaseId, the Discogs release number." % n)
        for k in ("artist", "title"):
            if not str(lab.get(k, "")).strip():
                sys.exit("Label %d (release %d) needs %s." % (n, lab["releaseId"], k))
        for k, v in list(lab.items()):
            if k == "pressing":
                lab[k] = [str(p).strip() for p in (v or []) if str(p).strip()]
            elif k != "releaseId":
                lab[k] = str(v).strip() if v is not None else ""


def make(labels, out):
    check(labels)
    fonts = Fonts()
    fonts.cover(json.dumps(labels, ensure_ascii=False) + STRIP_TEXT)
    pages = (len(labels) + PER_PAGE - 1) // PER_PAGE
    c = canvas.Canvas(out, pagesize=letter)
    c.setTitle("Record QR labels")
    cut = []
    for p in range(pages):
        head = ("Record QR labels · 8 per page, 3.75 × 2.5 in · print on US Letter at 100%% "
                "(Actual size), no scaling · page %d of %d" % (p + 1, pages))
        draw_line(c, fonts, MARGIN, PAGE_H - 0.3 * IN, [(head, Style("regular", 7, GREY))])
        # a 1-inch bar to check the printed scale with a ruler
        bx, by = PAGE_W - MARGIN - IN, PAGE_H - 0.3 * IN + 2
        c.setStrokeColor(black)
        c.setLineWidth(0.8)
        c.line(bx, by, bx + IN, by)
        c.line(bx, by - 3, bx, by + 3)
        c.line(bx + IN, by - 3, bx + IN, by + 3)
        draw_line(c, fonts, bx - 22, by - 2.5, [("1 in", Style("regular", 7, GREY))])
        for i, lab in enumerate(labels[p * PER_PAGE:(p + 1) * PER_PAGE]):
            r, col = divmod(i, COLS)
            x, top = MARGIN + col * CELL_W, PAGE_H - MARGIN - r * CELL_H
            fields = []
            draw_label(c, fonts, x, top, lab, fields)
            if fields:
                cut.append({"releaseId": lab["releaseId"], "cutShort": fields})
        # dashed cut lines over the whole grid
        c.setStrokeColor(Color(0.6, 0.6, 0.6))
        c.setLineWidth(0.5)
        c.setDash(3, 2)
        gx0, gy0 = MARGIN, PAGE_H - MARGIN - ROWS * CELL_H
        for k in range(COLS + 1):
            c.line(gx0 + k * CELL_W, gy0, gx0 + k * CELL_W, gy0 + ROWS * CELL_H)
        for k in range(ROWS + 1):
            c.line(gx0, gy0 + k * CELL_H, gx0 + COLS * CELL_W, gy0 + k * CELL_H)
        c.setDash()
        c.showPage()
    c.save()
    return {"pdf": out, "labels": len(labels), "pages": pages, "fonts": fonts.summary(),
            "missingCharacters": "".join(sorted(fonts.missing)), "cutShort": cut}


def main(argv):
    if argv[1:] == ["--check-fonts"]:
        f = Fonts()
        f.cover("Аутогенная Тренировка … · × セガ・ゲーム・ミュージック 如月小春")
        print(json.dumps({"fonts": f.summary(), "missingCharacters": "".join(sorted(f.missing))}, ensure_ascii=False, indent=1))
        return
    if len(argv) != 3:
        sys.exit(__doc__)
    with open(argv[1], encoding="utf-8") as fh:
        data = json.load(fh)
    print(json.dumps(make(data.get("labels") if isinstance(data, dict) else data, argv[2]), ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main(sys.argv)
