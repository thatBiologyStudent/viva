#!/usr/bin/env python3
"""Pack skill/viva-deck as viva-deck.skill and viva-deck.zip (the same zip), and copy it into the app."""
import pathlib
import shutil
import zipfile

root = pathlib.Path(__file__).resolve().parent.parent
src = root / "skill" / "viva-deck"
dist = root / "skill" / "dist"
dist.mkdir(parents=True, exist_ok=True)
out = dist / "viva-deck.skill"
skip = {"__pycache__", "preview", ".DS_Store"}
with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
    for f in sorted(src.rglob("*")):
        if f.is_file() and not skip & set(f.relative_to(src).parts):
            info = zipfile.ZipInfo("viva-deck/" + f.relative_to(src).as_posix(), (2026, 1, 1, 0, 0, 0))
            info.compress_type = zipfile.ZIP_DEFLATED
            info.external_attr = 0o644 << 16
            z.writestr(info, f.read_bytes())
shutil.copy(out, dist / "viva-deck.zip")
(root / "public").mkdir(exist_ok=True)
shutil.copy(out, root / "public" / "viva-deck.skill")
print(f"Built {out} and viva-deck.zip")

# The example deck, for "Try the example" in the app.
with zipfile.ZipFile(root / "public" / "example.viva", "w", zipfile.ZIP_DEFLATED) as z:
    for f in ("deck.json", "images/cell.png", "sources/Lecture 4 summary.md"):
        z.write(src / "example" / f, f)
