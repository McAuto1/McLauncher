"""Puts a pixel snow cap on McLauncher's menu widgets (buttons, slider handles, tabs, checkboxes).

Run from companion-mod/:  python art/snow_widgets.py
It always starts from the snow-free sprites in art/base/, so running it twice is safe.
"""
import json, random, shutil
from pathlib import Path
from PIL import Image

HERE = Path(__file__).parent
BASE = HERE / 'base'
OUT = HERE.parent / 'src/main/resources/assets/minecraft/textures/gui/sprites/widget'

SNOW = {
    'normal':   dict(top=(255, 255, 255), body=(230, 238, 249), shade=(185, 200, 223), glint=(255, 255, 255), blue=(214, 226, 243)),
    'hover':    dict(top=(255, 255, 255), body=(240, 246, 255), shade=(196, 212, 236), glint=(255, 255, 255), blue=(224, 235, 250)),
    'disabled': dict(top=(176, 182, 194), body=(150, 157, 171), shade=(118, 125, 140), glint=(176, 182, 194), blue=(142, 149, 164)),
}


def profile(width: int, seed: int, deep: int) -> list[int]:
    """Rows of snow per column: soft mounds of 3-5 rows (like a snow layer block), a few drips down to `deep`."""
    import math
    rnd = random.Random(seed)
    a, b = rnd.random() * 6, rnd.random() * 6
    small = width < 20
    out = []
    for x in range(width):
        if small:
            out.append(3)
            continue
        v = 3.5 + 1.5 * math.sin(x / 13 + a) + 0.6 * math.sin(x / 5.3 + b)
        out.append(max(3, min(5, round(v))))
    # Ends sit a bit lower so the corners look rounded.
    if not small:
        out[0] = out[-1] = 2
        out[1] = out[-2] = min(out[1], 3)
        for _ in range(width // 40):
            x = rnd.randrange(8, width - 8)
            out[x] = max(out[x], deep)
    return out


def cap(img: Image.Image, mode: str, seed: int, inset: int = 1, deep: int = 6) -> Image.Image:
    img = img.convert('RGBA')
    c = SNOW[mode]
    rnd = random.Random(seed * 7 + 1)
    w = img.width - 2 * inset
    heights = profile(w, seed, deep)
    for i, h in enumerate(heights):
        x = i + inset
        # A soft shadow on the button right under the snow.
        if h < img.height - 3:
            r, g, bl, al = img.getpixel((x, h))
            img.putpixel((x, h), (int(r * 0.72), int(g * 0.72), int(bl * 0.78), al))
        for y in range(h):
            if y == 0 or (y == 1 and h >= 4):
                col = c['top']
            elif y == h - 1:
                col = c['shade']
            elif y == h - 2 and h >= 4:
                col = c['blue']
            else:
                col = c['body']
            if 0 < y < h - 2 and rnd.random() < 0.08:
                col = c['blue']
            img.putpixel((x, y), col + (255,))
        # The top of a mound gets a bright edge where it steps up.
        if i and h > heights[i - 1] and h > 1:
            img.putpixel((x, 1), c['top'] + (255,))
    for _ in range(w // 22):
        x = rnd.randrange(inset + 3, img.width - inset - 3)
        img.putpixel((x, 1), c['glint'] + (255,))
    return img


def border_meta(name: str, top: int) -> None:
    meta_path = OUT / f'{name}.png.mcmeta'
    meta = json.loads(meta_path.read_text())
    s = meta['gui']['scaling']
    b = s.get('border', 0)
    if isinstance(b, int):
        b = {'left': b, 'top': b, 'right': b, 'bottom': b}
    b['top'] = max(b['top'], top)
    s['border'] = b
    meta_path.write_text(json.dumps(meta))


def run() -> None:
    # First run: keep the snow-free sprites as the base.
    if not BASE.exists():
        BASE.mkdir()
        for p in OUT.glob('*.png'):
            shutil.copy(p, BASE / p.name)
    jobs = [
        ('button', 'normal', 7), ('button_highlighted', 'hover', 7), ('button_disabled', 'disabled', 7),
        ('slider_handle', 'normal', 4), ('slider_handle_highlighted', 'hover', 4),
        ('tab', 'normal', 7), ('tab_highlighted', 'hover', 7), ('tab_selected', 'normal', 7), ('tab_selected_highlighted', 'hover', 7),
    ]
    for name, mode, top in jobs:
        src = Image.open(BASE / f'{name}.png')
        small = src.width < 20
        out = cap(src, mode, seed=len(name), deep=3 if small else 5)
        out.save(OUT / f'{name}.png')
        if (OUT / f'{name}.png.mcmeta').exists():
            border_meta(name, top)
    # Checkboxes: a little tuft on the top-left corner only.
    for name in ('checkbox', 'checkbox_highlighted', 'checkbox_selected', 'checkbox_selected_highlighted'):
        img = Image.open(BASE / f'{name}.png').convert('RGBA')
        c = SNOW['hover' if 'highlighted' in name else 'normal']
        for x, h in zip(range(1, 9), (2, 3, 3, 2, 2, 3, 2, 1)):
            for y in range(h):
                img.putpixel((x, y), (c['top'] if y == 0 else c['shade'] if y == h - 1 else c['body']) + (255,))
        img.save(OUT / f'{name}.png')
    print('Snow on', len(jobs) + 4, 'sprites')


if __name__ == '__main__':
    run()
