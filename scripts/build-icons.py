"""Draw the Viva logo and make every app icon from it. Run from anywhere: python3 scripts/build-icons.py

A V of two searchlight beams, like the letters of Dramatis and Alembic. Inside it an answer, ticked:
a viva is an exam taken by speaking. Everything is drawn here, so change it here and run this again.
"""
import json, pathlib, shutil, subprocess, tempfile

ROOT = pathlib.Path(__file__).resolve().parent.parent
ICONS = ROOT / 'src-tauri' / 'icons'

DEFS = '''<defs>
<linearGradient id="base" x2="0" y2="1"><stop stop-color="#241d1a"/><stop offset="1" stop-color="#130f22"/></linearGradient>
<radialGradient id="cool" cx=".5" cy="1.02" r=".66"><stop stop-color="#2e2464"/><stop offset=".45" stop-color="#36265c" stop-opacity=".8"/><stop offset="1" stop-color="#1a1430" stop-opacity="0"/></radialGradient>
<radialGradient id="warm" cx=".5" cy=".22" r=".6"><stop stop-color="#6b4a38"/><stop offset=".5" stop-color="#4a3528" stop-opacity=".75"/><stop offset="1" stop-color="#231c1a" stop-opacity="0"/></radialGradient>
<linearGradient id="gold" gradientUnits="userSpaceOnUse" x1="0" y1="225" x2="0" y2="828"><stop stop-color="#f2dfa4"/><stop offset="1" stop-color="#d59b45"/></linearGradient>
<linearGradient id="blue" gradientUnits="userSpaceOnUse" x1="0" y1="315" x2="0" y2="610"><stop stop-color="#5cd0f7"/><stop offset="1" stop-color="#6f7bf5"/></linearGradient>
</defs>'''


def ground(radius):
    return ''.join(f'<rect width="1024" height="1024" rx="{radius}" fill="url(#{g})"/>' for g in ('base', 'cool', 'warm'))


FRAME = '<rect x="37" y="37" width="950" height="950" rx="190" fill="none" stroke="url(#gold)" stroke-width="7"/>'
BEAMS = '<path fill="url(#gold)" d="M250 228h76L512 828zM774 228h-76L512 828z"/>'
RAYS = '<path d="M362 228l58 215M662 228l-58 215" stroke="url(#gold)" stroke-width="4" opacity=".55"/>'
BARS = '<path stroke="url(#gold)" stroke-width="8" stroke-linecap="round" d="M255 588V824M276 515V824M297 618V824M727 618V824M748 515V824M769 588V824"/>'
STAR = '<path fill="#fbeec2" d="M512 226l5 25 25 5-25 5-5 25-5-25-25-5 25-5z"/>'
ECHO = '<path stroke="#6f5bd0" stroke-width="8" stroke-linecap="round" d="M490 630v44M512 638v76M534 630v44"/>'


def answer(line=17, tick=24):
    return (f'<path d="M430 318h164a46 46 0 0 1 46 46v106a46 46 0 0 1-46 46h-42l-40 62-40-62h-42a46 46 0 0 1-46-46V364a46 46 0 0 1 46-46z" '
            f'fill="#30233a" stroke="url(#blue)" stroke-width="{line}" stroke-linejoin="round"/>'
            f'<path d="M452 417l42 44 82-92" fill="none" stroke="#fbeec2" stroke-width="{tick}" stroke-linecap="round" stroke-linejoin="round"/>')


ART = BARS + BEAMS + RAYS + STAR + answer() + ECHO


def scaled(body, k, cy=512):
    return f'<g transform="translate(512 512) scale({k}) translate(-512 {-cy})">{body}</g>'


def svg(body):
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024">{DEFS}{body}</svg>\n'


full = ground(230) + FRAME + ART
# For small places: no frame and no fine lines, everything larger.
small = ground(230) + scaled(BEAMS + answer(26, 34), 1.36, 528)



def mark(gold, blue, tick):
    """The V alone, without a tile, for beside the name. The beams stop short of the answer instead of running behind it."""
    shape = 'M430 318h164a46 46 0 0 1 46 46v106a46 46 0 0 1-46 46h-42l-40 62-40-62h-42a46 46 0 0 1-46-46V364a46 46 0 0 1 46-46z'
    stops = ''.join(
        f'<linearGradient id="{i}" gradientUnits="userSpaceOnUse" x1="0" y1="{y1}" x2="0" y2="{y2}"><stop stop-color="{c[0]}"/><stop offset="1" stop-color="{c[1]}"/></linearGradient>'
        for i, c, y1, y2 in (('gold', gold, 225, 828), ('blue', blue, 315, 610)))
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="212 228 600 600"><defs>{stops}'
            f'<mask id="cut" maskUnits="userSpaceOnUse" x="212" y="228" width="600" height="600"><path fill="#fff" d="M212 228h600v600H212z"/><path d="{shape}" stroke="#000" stroke-width="58" stroke-linejoin="round"/></mask></defs>'
            f'<g mask="url(#cut)">{BEAMS}</g>'
            f'<path d="{shape}" fill="none" stroke="url(#blue)" stroke-width="30" stroke-linejoin="round"/>'
            f'<path d="M452 417l42 44 82-92" fill="none" stroke="{tick}" stroke-width="38" stroke-linecap="round" stroke-linejoin="round"/></svg>\n')


(ROOT / 'branding').mkdir(exist_ok=True)
(ROOT / 'public/mark-dark.svg').write_text(mark(('#f2dfa4', '#d59b45'), ('#5cd0f7', '#6f7bf5'), '#fbeec2'))
(ROOT / 'public/mark-light.svg').write_text(mark(('#b9791f', '#8a560a'), ('#1f7fb0', '#4a4fd0'), '#1e1b16'))
(ROOT / 'branding/viva-icon.svg').write_text(svg(full))
(ROOT / 'public/logo.svg').write_text(svg(full))
(ROOT / 'public/favicon.svg').write_text(svg(small))


def tauri_icon(source, out, *more):
    subprocess.run(['bun', 'x', 'tauri', 'icon', str(source), '-o', str(out), *more], cwd=ROOT, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


with tempfile.TemporaryDirectory() as t:
    t = pathlib.Path(t)
    # Android cuts its own shape and shows only the middle, so the art is smaller there.
    layers = {'full': full, 'mac': scaled(full, .805), 'back': ground(0), 'front': scaled(ART, .72, 528)}
    for name, body in layers.items():
        (t / f'{name}.svg').write_text(svg(body))
        tauri_icon(t / f'{name}.svg', t / name, '-p', '1024')
    png = {n: str(t / n / '1024x1024.png') for n in layers}
    (t / 'icons.json').write_text(json.dumps({'default': png['full'], 'bg_color': '#241d1a', 'android_bg': png['back'], 'android_fg': png['front'], 'android_fg_scale': 100}))
    tauri_icon(t / 'icons.json', ICONS)
    # The Mac expects a margin around the tile.
    tauri_icon(png['mac'], t / 'macicons')
    shutil.copy(t / 'macicons/icon.icns', ICONS / 'icon.icns')
    # The 32 px icon in Windows lists is too small for the fine lines.
    (t / 'small.svg').write_text(svg(small))
    tauri_icon(t / 'small.svg', t / 'small')
    shutil.copy(t / 'small/32x32.png', ICONS / '32x32.png')
    shutil.copy(png['full'], ROOT / 'branding/viva-icon.png')
print('Icons written to', ICONS)
