#!/usr/bin/env python3
"""Check, preview and pack Viva question decks. Needs only Python 3.8+.

  viva.py validate <folder | deck.json | file.viva>
  viva.py preview  <folder> [-o <output folder>]
  viva.py pack     <folder> [-o <file.viva>] [--no-source]
"""
import argparse
import datetime
import json
import math
import os
import re
import shutil
import struct
import subprocess
import sys
import tempfile
import zipfile
import zlib

TYPES = ["multiple_choice", "fill_gaps", "short_answer", "long_answer", "image_label"]
MODES = ["type", "word_bank", "click"]
SOURCES = ["past_exam", "summary", "slides", "other"]
IMAGE_FILE = re.compile(r"images/[^/\\]+\.(png|jpe?g|webp)", re.I)
ID = re.compile(r"[^\s/]{1,120}")
GAP = re.compile(r"\{\{\s*([^{}\s]+)\s*\}\}")
COMMON = ["id", "type", "prompt", "topic", "points", "importance", "importance_reason", "source", "image", "explanation"]
FIELDS = {
    "multiple_choice": ["options", "shuffle"],
    "fill_gaps": ["text", "gaps", "word_bank", "distractors"],
    "short_answer": ["accepted", "numeric", "list", "key_points", "model_answer"],
    "long_answer": ["key_points", "model_answer"],
    "image_label": ["targets", "modes", "distractors"],
}


# --- validation: the same checks and codes as src/format/validate.ts in the app ----------------

def is_text(v):
    return isinstance(v, str) and v.strip() != ""


def is_num(v):
    return isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v)


def is_whole(v):
    return is_num(v) and float(v).is_integer()


def in_unit(v):
    return is_num(v) and 0 <= v <= 1


def is_text_list(v):
    return isinstance(v, list) and len(v) > 0 and all(is_text(x) for x in v)


def is_numeric(v):
    return isinstance(v, dict) and is_num(v.get("value")) and (
        "tolerance" not in v or (is_num(v["tolerance"]) and v["tolerance"] >= 0))


def is_date(v):
    if not isinstance(v, str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", v):
        return False
    try:
        datetime.date.fromisoformat(v)
        return True
    except ValueError:
        return False


class Checker:
    def __init__(self, images=None):
        self.issues = []
        self.images = images

    def err(self, code, where, message):
        self.issues.append(("error", code, where, message))

    def warn(self, code, where, message):
        self.issues.append(("warning", code, where, message))

    def deck(self, d):
        if not isinstance(d, dict):
            self.err("format", "deck", "deck.json must contain one JSON object.")
            return self.issues
        if d.get("format") != "viva":
            self.err("format", "deck", '"format" must be "viva".')
        if not is_num(d.get("version")) or d["version"] != 1:
            self.err("version", "deck", '"version" must be 1.')
        if not isinstance(d.get("id"), str) or not ID.fullmatch(d["id"]):
            self.err("id", "deck", '"id" must be a short text without spaces or slashes.')
        if not is_text(d.get("subject")):
            self.err("subject", "deck", '"subject" is missing.')
        if not is_text(d.get("title")):
            self.err("title", "deck", '"title" is missing.')
        if "kind" in d and d["kind"] not in ("lecture", "past_exam"):
            self.err("kind", "deck", '"kind" must be one of: lecture, past_exam.')
        if "lecture_date" not in d:
            self.warn("lecture_date_missing", "deck", '"lecture_date" is missing, so the app cannot sort this file by date.')
        elif not is_date(d["lecture_date"]):
            self.err("lecture_date", "deck", '"lecture_date" must be a real date like 2026-11-03.')
        if "exam_profile" in d:
            self.profile(d["exam_profile"])
        qs = d.get("questions")
        if not isinstance(qs, list) or not qs:
            self.err("questions_empty", "deck", '"questions" must be a list with at least one question.')
        else:
            seen = set()
            for i, q in enumerate(qs):
                name = f" ({q['id']})" if isinstance(q, dict) and is_text(q.get("id")) else ""
                self.question(q, f"questions[{i}]{name}", seen)
        return self.issues

    def profile(self, p):
        def bad(m):
            self.err("exam_profile", "exam_profile", m)
        if not isinstance(p, dict):
            return bad('"exam_profile" must be an object.')
        if not is_num(p.get("duration_minutes")) or p["duration_minutes"] <= 0:
            bad('"duration_minutes" must be a positive number.')
        if not isinstance(p.get("sections"), list) or not p["sections"]:
            return bad('"sections" must be a list with at least one section.')
        for s in p["sections"]:
            if not isinstance(s, dict) or s.get("type") not in TYPES:
                bad('Each section needs a "type": ' + ", ".join(TYPES) + ".")
            elif not is_whole(s.get("count")) or s["count"] < 1:
                bad('Each section needs a "count" of 1 or more.')
            elif "points_each" in s and (not is_num(s["points_each"]) or s["points_each"] <= 0):
                bad('"points_each" must be a positive number.')

    def question(self, q, where, seen):
        if not isinstance(q, dict):
            return self.err("q_type", where, "A question must be an object.")
        qid = q.get("id")
        if not isinstance(qid, str) or not ID.fullmatch(qid):
            self.err("q_id", where, '"id" must be a short text without spaces or slashes.')
        elif qid in seen:
            self.err("q_id_duplicate", where, f'The id "{qid}" is used twice.')
        else:
            seen.add(qid)
        t = q.get("type")
        if t not in TYPES:
            return self.err("q_type", where, '"type" must be one of: ' + ", ".join(TYPES) + ".")
        if not is_text(q.get("prompt")):
            self.err("q_prompt", where, '"prompt" is missing.')
        if not is_num(q.get("points")) or q["points"] <= 0:
            self.err("q_points", where, '"points" must be a positive number.')
        if not is_whole(q.get("importance")) or not 1 <= q["importance"] <= 5:
            self.err("q_importance", where, '"importance" must be a whole number from 1 to 5.')
        if "source" in q and (not isinstance(q["source"], dict) or q["source"].get("kind") not in SOURCES):
            self.err("q_source", where, '"source.kind" must be one of: ' + ", ".join(SOURCES) + ".")
        for k in q:
            if k not in COMMON and k not in FIELDS[t]:
                self.warn("unknown_field", where, f'"{k}" is not a field of {t} and is ignored.')
        if not is_text(q.get("explanation")):
            self.warn("explanation_missing", where, 'No "explanation" to show after answering.')
        if "image" in q:
            self.image(q["image"], where)
        getattr(self, t)(q, where)

    def multiple_choice(self, q, where):
        o = q.get("options")
        if not isinstance(o, list) or len(o) < 2:
            return self.err("options_count", where, '"options" needs at least two entries.')
        if not all(isinstance(x, dict) and is_text(x.get("text")) for x in o):
            return self.err("options_text", where, 'Every option needs a "text".')
        if not any(x.get("correct") is True for x in o):
            self.err("options_correct", where, 'No option is marked "correct": true.')

    def fill_gaps(self, q, where):
        if not is_text(q.get("text")):
            return self.err("gaps_mismatch", where, '"text" with {{gap}} markers is missing.')
        gaps = q["gaps"] if isinstance(q.get("gaps"), list) else []
        found = GAP.findall(q["text"])
        defined = [str(g.get("id")) if isinstance(g, dict) else "" for g in gaps]
        if not found or sorted(found) != sorted(defined) or len(set(found)) != len(found):
            self.err("gaps_mismatch", where, f'The markers in "text" ({", ".join(found) or "none"}) and the ids in "gaps" ({", ".join(defined) or "none"}) must match one to one.')
        for g in gaps:
            if not isinstance(g, dict) or (not is_text_list(g.get("accepted")) and not is_numeric(g.get("numeric"))):
                gid = g.get("id") if isinstance(g, dict) else "?"
                self.err("gap_accepted", where, f'Gap "{gid}" needs "accepted" answers or a "numeric" answer.')

    def short_answer(self, q, where):
        kinds = [k for k in ("accepted", "numeric", "list", "key_points") if k in q]
        if not kinds:
            return self.err("answer_missing", where, 'Needs one of "accepted", "numeric", "list" or "key_points".')
        if len(kinds) > 1:
            return self.err("answer_conflict", where, "Use only one of: " + ", ".join(kinds) + ".")
        k = kinds[0]
        if k == "accepted" and not is_text_list(q[k]):
            self.err("answer_missing", where, '"accepted" must be a list of texts.')
        if k == "numeric" and not is_numeric(q[k]):
            self.err("answer_missing", where, '"numeric" needs a number as "value".')
        if k == "list":
            lst = q[k]
            items = lst.get("items") if isinstance(lst, dict) else None
            if not isinstance(items, list) or not items or not all(is_text_list(i) for i in items):
                self.err("answer_missing", where, '"list.items" must be a list of lists of accepted texts.')
            elif not is_whole(lst.get("required")) or not 1 <= lst["required"] <= len(items):
                self.err("list_required", where, '"list.required" must be between 1 and the number of items.')
        if k == "key_points":
            self.long_answer(q, where)

    def long_answer(self, q, where):
        if not is_text(q.get("model_answer")):
            self.err("model_answer", where, '"model_answer" is missing.')
        kp = q.get("key_points")
        if not isinstance(kp, list) or not kp or not all(
                isinstance(k, dict) and is_text(k.get("text")) and is_num(k.get("points")) and k["points"] > 0 for k in kp):
            self.err("key_points", where, '"key_points" must be a list of { "text", "points" } with points above 0.')

    def image_label(self, q, where):
        if "image" not in q:
            self.err("image_file", where, 'An image question needs an "image".')
        m = q.get("modes")
        if not isinstance(m, list) or not m or not all(x in MODES for x in m):
            self.err("modes", where, '"modes" must list one or more of: ' + ", ".join(MODES) + ".")
        ts = q.get("targets")
        if not isinstance(ts, list) or not ts:
            return self.err("targets_empty", where, '"targets" needs at least one entry.')
        ids = set()
        for t in ts:
            if not isinstance(t, dict) or not is_text(t.get("id")) or t["id"] in ids:
                self.err("target_id", where, 'Every target needs its own "id".')
                continue
            ids.add(t["id"])
            p = t.get("polygon")
            poly_ok = "polygon" not in t or (isinstance(p, list) and len(p) >= 3 and all(
                isinstance(c, list) and len(c) == 2 and all(in_unit(v) for v in c) for c in p))
            rad_ok = "radius" not in t or (is_num(t["radius"]) and 0 < t["radius"] <= 0.5)
            if not in_unit(t.get("x")) or not in_unit(t.get("y")) or not poly_ok or not rad_ok:
                self.err("target_position", where, f'Target "{t["id"]}": positions are fractions of the image size, from 0 to 1.')
            if not is_text_list(t.get("accepted")):
                self.err("target_accepted", where, f'Target "{t["id"]}" needs "accepted" names.')

    def image(self, img, where):
        if not isinstance(img, dict) or not isinstance(img.get("file"), str) or not IMAGE_FILE.fullmatch(img["file"]):
            return self.err("image_file", where, '"image.file" must look like images/name.png (png, jpg or webp).')
        if self.images is not None and img["file"] not in self.images:
            self.err("image_missing", where, f'{img["file"]} is not in the file.')
        if "masks" in img:
            ok = isinstance(img["masks"], list) and all(
                isinstance(m, dict) and in_unit(m.get("x")) and in_unit(m.get("y")) and
                is_num(m.get("w")) and is_num(m.get("h")) and 0 < m["w"] <= 1 and 0 < m["h"] <= 1 for m in img["masks"])
            if not ok:
                self.err("mask", where, "Masks need x, y, w and h as fractions of the image size.")


# --- reading ------------------------------------------------------------------------------------

def fail(message):
    print("ERROR: " + message, file=sys.stderr)
    sys.exit(1)


def parse(text):
    try:
        return json.loads(text.lstrip("\ufeff"))
    except json.JSONDecodeError as e:
        fail(f"deck.json is not valid JSON: {e}")


def load(path):
    """Returns (deck, image names or None)."""
    if os.path.isdir(path):
        f = os.path.join(path, "deck.json")
        if not os.path.isfile(f):
            fail(f"There is no deck.json in {path}")
        folder = os.path.join(path, "images")
        images = {f"images/{n}" for n in os.listdir(folder)} if os.path.isdir(folder) else set()
        with open(f, encoding="utf-8") as h:
            return parse(h.read()), images
    if not os.path.isfile(path):
        fail(f"{path} does not exist")
    if zipfile.is_zipfile(path):
        with zipfile.ZipFile(path) as z:
            if "deck.json" not in z.namelist():
                fail("There is no deck.json at the top level of the file.")
            return parse(z.read("deck.json").decode("utf-8")), {n for n in z.namelist() if n.startswith("images/")}
    with open(path, encoding="utf-8") as h:
        images = os.path.join(os.path.dirname(os.path.abspath(path)), "images")
        names = {f"images/{n}" for n in os.listdir(images)} if os.path.isdir(images) else set()
        return parse(h.read()), names


def check(path):
    deck, images = load(path)
    issues = Checker(images).deck(deck)
    errors = [i for i in issues if i[0] == "error"]
    for level, _code, where, message in issues:
        print(f"{level.upper():7} {where}: {message}")
    if not errors:
        qs = deck["questions"]
        print(f"OK: {len(qs)} questions, {len(issues)} warnings")
        for t in TYPES:
            n = sum(q["type"] == t for q in qs)
            if n:
                print(f"  {t}: {n}")
        print("  importance 5 to 1: " + " / ".join(str(sum(q["importance"] == i for q in qs)) for i in (5, 4, 3, 2, 1)))
    else:
        print(f"{len(errors)} errors, {len(issues) - len(errors)} warnings")
    return deck, not errors


# --- packing ------------------------------------------------------------------------------------

def source_texts(folder):
    """Names of the usable texts in sources/, with a note about each file that is not one."""
    base, good = os.path.join(folder, "sources"), []
    for name in sorted(os.listdir(base)) if os.path.isdir(base) else []:
        path = os.path.join(base, name)
        if name.startswith(".") or not os.path.isfile(path):
            continue
        with open(path, "rb") as h:
            data = h.read()
        try:
            text = data.decode("utf-8")
        except UnicodeDecodeError:
            text = ""
        if not re.search(r"\.(md|markdown|txt|tex)$", name, re.I) or not text.strip() or "\0" in text:
            print(f"SKIPPED sources/{name}: only UTF-8 text files (.md, .txt, .tex) belong there")
        elif len(data) > 2 * 1024 * 1024:
            print(f"SKIPPED sources/{name}: larger than 2 MB")
        else:
            good.append(name)
    return good


NO_SOURCE = "There is no source text in sources/. The app needs it to explain why an answer is wrong. Copy the summary there as .md, .txt or .tex, or write a .md file from the PDF, slides or notes."


def pack(folder, out, no_source=False):
    if not os.path.isdir(folder):
        fail("pack needs the folder that contains deck.json")
    deck, ok = check(folder)
    if not ok:
        fail("Fix the errors above, then pack again.")
    texts = source_texts(folder)
    if not texts and not no_source:
        fail(NO_SOURCE + " Only if the user has no material to use: pack again with --no-source.")
    if not out:
        # A past exam may have no date, or share it with a lecture.
        date = deck["title"] if deck.get("kind") == "past_exam" else deck.get("lecture_date", "")
        out = re.sub(r'[\\/:*?"<>|]+', "-", f'{deck["subject"]} {date}'.strip()) + ".viva"
    used = sorted({q["image"]["file"] for q in deck["questions"] if "image" in q})
    tmp = out + ".tmp"
    with zipfile.ZipFile(tmp, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("deck.json", json.dumps(deck, ensure_ascii=False, indent=2))
        for name in used:
            z.write(os.path.join(folder, *name.split("/")), name)
        for name in texts:
            z.write(os.path.join(folder, "sources", name), "sources/" + name)
    os.replace(tmp, out)
    print(f"Packed: {os.path.abspath(out)} ({os.path.getsize(out) // 1024 + 1} KB, {len(used)} images, {len(texts)} source texts)")


# --- preview: a tiny PNG reader and painter, so no image library is needed ------------------------

def to_png(path):
    """Path of a PNG version of the image: with Pillow, or the tools macOS and many Linux systems have."""
    with open(path, "rb") as h:
        if h.read(8) == b"\x89PNG\r\n\x1a\n":
            return path
    fd, out = tempfile.mkstemp(suffix=".png")
    os.close(fd)
    try:
        from PIL import Image
        Image.open(path).convert("RGB").save(out)
        return out
    except ImportError:
        pass
    for cmd in (["sips", "-s", "format", "png", path, "--out", out], ["magick", path, out], ["ffmpeg", "-y", "-loglevel", "error", "-i", path, out]):
        if shutil.which(cmd[0]) and subprocess.run(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL).returncode == 0:
            return out
    return None


def read_png(path):
    with open(path, "rb") as h:
        data = h.read()
    pos, idat, palette, header = 8, b"", None, None
    while pos < len(data):
        size, kind = struct.unpack(">I4s", data[pos:pos + 8])
        body = data[pos + 8:pos + 8 + size]
        if kind == b"IHDR":
            header = struct.unpack(">IIBBBBB", body)
        elif kind == b"PLTE":
            palette = body
        elif kind == b"IDAT":
            idat += body
        pos += 12 + size
    w, h, depth, color, _, _, interlace = header
    if interlace or (depth != 8 and not (color in (0, 3) and depth < 8) and depth != 16):
        raise ValueError("unsupported PNG variant")
    channels = {0: 1, 2: 3, 3: 1, 4: 2, 6: 4}[color]
    raw = zlib.decompress(idat)
    stride = (w * channels * depth + 7) // 8
    bpp = max(1, channels * depth // 8)
    prev, rows, p = bytearray(stride), [], 0
    for _ in range(h):
        f, line = raw[p], bytearray(raw[p + 1:p + 1 + stride])
        p += 1 + stride
        if f == 1:
            for i in range(bpp, stride):
                line[i] = (line[i] + line[i - bpp]) & 255
        elif f == 2:
            for i in range(stride):
                line[i] = (line[i] + prev[i]) & 255
        elif f == 3:
            for i in range(stride):
                line[i] = (line[i] + (((line[i - bpp] if i >= bpp else 0) + prev[i]) >> 1)) & 255
        elif f == 4:
            for i in range(stride):
                a = line[i - bpp] if i >= bpp else 0
                b, c = prev[i], prev[i - bpp] if i >= bpp else 0
                e = a + b - c
                pa, pb, pc = abs(e - a), abs(e - b), abs(e - c)
                line[i] = (line[i] + (a if pa <= pb and pa <= pc else b if pb <= pc else c)) & 255
        rows.append(line)
        prev = line
    out = bytearray(w * h * 3)
    for y, line in enumerate(rows):
        if depth == 16:
            line = line[::2]
        elif depth < 8:
            top = (1 << depth) - 1
            scale = 1 if color == 3 else 255 // top
            line = bytearray(((line[x * depth // 8] >> (8 - depth - x * depth % 8)) & top) * scale for x in range(w))
        o = y * w * 3
        for x in range(w):
            if color == 3:
                rgb = palette[line[x] * 3:line[x] * 3 + 3]
            elif color in (0, 4):
                rgb = bytes([line[x * channels]]) * 3
            else:
                rgb = line[x * channels:x * channels + 3]
            if color in (4, 6):  # on white
                a = line[x * channels + channels - 1]
                if a < 255:
                    rgb = bytes((c * a + 255 * (255 - a)) // 255 for c in rgb)
            out[o + x * 3:o + x * 3 + 3] = rgb
    return w, h, out


def write_png(path, w, h, px):
    raw = b"".join(b"\0" + bytes(px[y * w * 3:(y + 1) * w * 3]) for y in range(h))

    def chunk(kind, body):
        return struct.pack(">I", len(body)) + kind + body + struct.pack(">I", zlib.crc32(kind + body))
    with open(path, "wb") as f:
        f.write(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)) +
                chunk(b"IDAT", zlib.compress(raw, 6)) + chunk(b"IEND", b""))


GLYPHS = {"0": "75557", "1": "26227", "2": "71747", "3": "71717", "4": "55711", "5": "74717", "6": "74757", "7": "71122", "8": "75757", "9": "75717"}


class Canvas:
    def __init__(self, w, h, px):
        self.w, self.h, self.px = w, h, px

    def dot(self, x, y, c, a=1.0):
        x, y = int(x), int(y)
        if 0 <= x < self.w and 0 <= y < self.h:
            i = (y * self.w + x) * 3
            for k in range(3):
                self.px[i + k] = int(self.px[i + k] * (1 - a) + c[k] * a)

    def rect(self, x, y, w, h, c, a=1.0):
        for yy in range(int(y), int(y + h)):
            for xx in range(int(x), int(x + w)):
                self.dot(xx, yy, c, a)

    def disc(self, cx, cy, r, c, a=1.0, inner=0.0):
        for yy in range(int(cy - r), int(cy + r) + 1):
            for xx in range(int(cx - r), int(cx + r) + 1):
                if inner <= math.hypot(xx - cx, yy - cy) <= r:
                    self.dot(xx, yy, c, a)

    def line(self, x0, y0, x1, y1, c, t):
        n = max(1, int(max(abs(x1 - x0), abs(y1 - y0))))
        for i in range(n + 1):
            self.rect(x0 + (x1 - x0) * i / n - t / 2, y0 + (y1 - y0) * i / n - t / 2, max(1, t), max(1, t), c)

    def number(self, cx, cy, text, s, c):
        x0 = cx - (len(text) * 4 - 1) * s / 2
        for n, ch in enumerate(text):
            for row, bits in enumerate(GLYPHS[ch]):
                for col in range(3):
                    if int(bits) >> (2 - col) & 1:
                        self.rect(x0 + (n * 4 + col) * s, cy + (row - 2.5) * s, s, s, c)


def preview(folder, out):
    deck, ok = check(folder)
    if not ok:
        fail("Fix the errors above first.")
    out = out or os.path.join(folder, "preview")
    todo = [q for q in deck["questions"] if q["type"] == "image_label" or q.get("image", {}).get("masks")]
    if not todo:
        print("No image questions to preview.")
        return
    os.makedirs(out, exist_ok=True)
    blue, orange, white = (31, 79, 216), (230, 110, 0), (255, 255, 255)
    for q in todo:
        src = os.path.join(folder, *q["image"]["file"].split("/"))
        png = to_png(src)
        try:
            if not png:
                raise ValueError("install Pillow (pip install pillow) or use a PNG")
            w, h, px = read_png(png)
        except Exception as e:  # noqa: BLE001 - one bad picture must not stop the others
            print(f'SKIPPED {q["id"]}: cannot draw on {q["image"]["file"]}: {e}')
            continue
        finally:
            if png and png != src:
                os.remove(png)
        c = Canvas(w, h, px)
        t = max(2, w // 400)
        for m in q["image"].get("masks", []):
            c.rect(m["x"] * w, m["y"] * h, m["w"] * w, m["h"] * h, orange, 0.45)
        r = max(10, w * 0.016)
        print(f'{q["id"]}: {w} x {h} px')
        for n, target in enumerate(q.get("targets", []), 1):
            x, y = target["x"] * w, target["y"] * h
            if "polygon" in target:
                pts = [(a * w, b * h) for a, b in target["polygon"]]
                for (x0, y0), (x1, y1) in zip(pts, pts[1:] + pts[:1]):
                    c.line(x0, y0, x1, y1, blue, t)
            else:
                rad = target.get("radius", 0.05) * w
                c.disc(x, y, rad, blue, 1, rad - t)
            c.disc(x, y, r + t, white)
            c.disc(x, y, r, blue)
            c.number(x, y, str(n), max(1, r / 5), white)
            print(f'  {n} = {target["accepted"][0]}')
        file = os.path.join(out, re.sub(r"[^\w.-]+", "_", q["id"]) + ".png")
        write_png(file, w, h, px)
        print(f"  -> {os.path.abspath(file)}")
    print("Blue: marker and clickable area. Orange: masks (solid in the app). Open the pictures and check them.")


def main():
    for s in (sys.stdout, sys.stderr):
        if hasattr(s, "reconfigure"):
            s.reconfigure(encoding="utf-8")
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("command", choices=["validate", "preview", "pack"])
    p.add_argument("path")
    p.add_argument("-o", "--out")
    p.add_argument("--no-source", action="store_true", help="pack without a source text")
    a = p.parse_args()
    if a.command == "validate":
        ok = check(a.path)[1]
        if os.path.isdir(a.path) and not source_texts(a.path):
            print("WARNING sources: " + NO_SOURCE)
        sys.exit(0 if ok else 1)
    if a.command == "preview":
        preview(a.path, a.out)
    else:
        pack(a.path, a.out, a.no_source)


if __name__ == "__main__":
    main()
