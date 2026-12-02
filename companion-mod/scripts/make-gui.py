"""
Draws McLauncher's own menu art for the game: buttons, sliders, text fields, tabs, checkboxes, scroll bars and
menu backgrounds. Same pixel style as Minecraft (1px outline, light top edge, dark bottom edge, a little noise),
in the launcher's colors: midnight blue, lantern gold for focus, creeper green for ticks.
Nothing is copied from Minecraft: every pixel is drawn here. The .mcmeta files only say how to stretch them.

    python companion-mod/scripts/make-gui.py
"""
import json
import os
import random
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', 'src', 'main', 'resources', 'assets', 'minecraft', 'textures', 'gui')

# Launcher tokens (launcher/src/renderer/styles/tokens.css)
M950, M900, M850, M800, M700, M600 = '#060d1f', '#0b1630', '#0f1c3b', '#13234a', '#1c3160', '#2a4478'
FROST, MUTED = '#9fd3ff', '#6f86b3'
LANTERN, LANTERN4 = '#ffd98f', '#ffc45c'
CREEPER, CREEPER7 = '#8fdc6a', '#2f7a26'


def rgb(h, a=255):
    h = h.lstrip('#')
    return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16), a)


def shade(h, k):
    r, g, b, a = rgb(h)
    t = 255 if k > 0 else 0
    k = abs(k)
    return '#%02x%02x%02x' % tuple(round(c + (t - c) * k) for c in (r, g, b))


def img(w, h):
    return Image.new('RGBA', (w, h), (0, 0, 0, 0))


def noisy_fill(im, box, base, seed, amount=0.06, alpha=255):
    """Fill with the base color plus Minecraft-like pixel noise (a few lighter and darker specks)."""
    rnd = random.Random(seed)
    x0, y0, x1, y1 = box
    light, dark = shade(base, amount), shade(base, -amount)
    for y in range(y0, y1):
        for x in range(x0, x1):
            r = rnd.random()
            im.putpixel((x, y), rgb(light if r < 0.18 else dark if r < 0.36 else base, alpha))


def outline(im, color, sides='tlbr', alpha=255):
    w, h = im.size
    c = rgb(color, alpha)
    for x in range(w):
        if 't' in sides: im.putpixel((x, 0), c)
        if 'b' in sides: im.putpixel((x, h - 1), c)
    for y in range(h):
        if 'l' in sides: im.putpixel((0, y), c)
        if 'r' in sides: im.putpixel((w - 1, y), c)


def bevel_button(w, h, base, top, bottom, line, seed):
    im = img(w, h)
    noisy_fill(im, (1, 1, w - 1, h - 1), base, seed)
    for x in range(1, w - 1):
        im.putpixel((x, 1), rgb(top))
        im.putpixel((x, h - 2), rgb(bottom))
        im.putpixel((x, h - 3), rgb(shade(bottom, 0.12)))
    for y in range(1, h - 2):
        im.putpixel((1, y), rgb(top))
    outline(im, line)
    return im


def flat_box(w, h, fill, line, seed, noise=0.04):
    im = img(w, h)
    noisy_fill(im, (1, 1, w - 1, h - 1), fill, seed, noise)
    outline(im, line)
    return im


def save(im, rel, mcmeta=None):
    path = os.path.join(OUT, rel)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    im.save(path)
    if mcmeta:
        with open(path + '.mcmeta', 'w') as f:
            json.dump({'gui': {'scaling': mcmeta}}, f)


def nine(w, h, border):
    return {'type': 'nine_slice', 'width': w, 'height': h, 'border': border}


W = 'sprites/widget/'

# Buttons
save(bevel_button(200, 20, M600, shade(M600, 0.16), M800, M950, 1), W + 'button.png', nine(200, 20, 3))
save(bevel_button(200, 20, '#34548f', shade('#34548f', 0.2), M700, LANTERN, 2), W + 'button_highlighted.png', nine(200, 20, 3))
save(flat_box(200, 20, M800, M950, 3, 0.03), W + 'button_disabled.png', nine(200, 20, 1))

# Sliders
save(flat_box(200, 20, M900, M950, 4), W + 'slider.png', nine(200, 20, 1))
save(flat_box(200, 20, M900, LANTERN, 5), W + 'slider_highlighted.png', nine(200, 20, 1))
handle = {'left': 2, 'top': 2, 'right': 2, 'bottom': 3}
save(bevel_button(8, 20, M600, shade(M600, 0.2), M800, M950, 6), W + 'slider_handle.png', nine(8, 20, handle))
save(bevel_button(8, 20, '#34548f', shade('#34548f', 0.25), M700, LANTERN, 7), W + 'slider_handle_highlighted.png', nine(8, 20, handle))

# Text fields
save(flat_box(200, 20, M950, MUTED, 8, 0.03), W + 'text_field.png', nine(200, 20, 1))
save(flat_box(200, 20, M950, LANTERN, 9, 0.03), W + 'text_field_highlighted.png', nine(200, 20, 1))

# Tabs (open at the bottom, they sit on the header line)
tab_border = {'left': 2, 'top': 2, 'right': 2, 'bottom': 0}


def tab(fill, line, inner, seed, gold=False):
    im = img(130, 24)
    noisy_fill(im, (1, 1, 129, 24), fill, seed, 0.04)
    for x in range(1, 129):
        im.putpixel((x, 1), rgb(LANTERN4 if gold else inner))
        if gold: im.putpixel((x, 2), rgb(shade(LANTERN4, -0.25)))
    for y in range(1, 24):
        im.putpixel((1, y), rgb(inner))
    outline(im, line, 'tlr')
    return im


save(tab(M850, M950, M700, 10), W + 'tab.png', nine(130, 24, tab_border))
save(tab(M800, LANTERN, M600, 11), W + 'tab_highlighted.png', nine(130, 24, tab_border))
save(tab(M700, M950, M600, 12, True), W + 'tab_selected.png', nine(130, 24, tab_border))
save(tab(M700, LANTERN, M600, 13, True), W + 'tab_selected_highlighted.png', nine(130, 24, tab_border))

# Scroll bar
sc = flat_box(6, 32, MUTED, M950, 14, 0.05)
for y in range(1, 31): sc.putpixel((1, y), rgb(FROST))
save(sc, W + 'scroller.png', nine(6, 32, 1))
save(flat_box(6, 32, M950, M950, 15, 0.02), W + 'scroller_background.png', nine(6, 32, 1))

# Checkboxes (drawn at their real size, no stretching)
TICK = [(5, 10), (6, 11), (7, 12), (8, 13), (9, 12), (10, 11), (11, 10), (12, 9), (13, 8), (14, 7), (15, 6)]


def checkbox(line, ticked, seed):
    im = flat_box(20, 20, M950, line, seed, 0.03)
    if ticked:
        for x, y in TICK:
            for dy in (0, 1):
                im.putpixel((x, y + dy), rgb(CREEPER))
            im.putpixel((x, y + 2), rgb(CREEPER7))
    return im


save(checkbox(MUTED, False, 16), W + 'checkbox.png')
save(checkbox(LANTERN, False, 17), W + 'checkbox_highlighted.png')
save(checkbox(MUTED, True, 18), W + 'checkbox_selected.png')
save(checkbox(LANTERN, True, 19), W + 'checkbox_selected_highlighted.png')

# Menu backgrounds: tiles drawn over the blurred panorama (title menus) or the world (pause menu)
def tile(base, alpha, seed):
    im = img(16, 16)
    noisy_fill(im, (0, 0, 16, 16), base, seed, 0.05, alpha)
    return im


save(tile(M900, 190, 20), 'menu_background.png')
save(tile(M950, 215, 21), 'menu_list_background.png')
save(tile(M900, 120, 22), 'inworld_menu_background.png')
save(tile(M950, 160, 23), 'inworld_menu_list_background.png')
save(tile(M950, 225, 24), 'tab_header_background.png')


def separator(top, bottom, alpha=255):
    im = img(32, 2)
    for x in range(32):
        im.putpixel((x, 0), rgb(top, alpha))
        im.putpixel((x, 1), rgb(bottom, alpha))
    return im


save(separator(shade(M600, 0.2), M950), 'header_separator.png')
save(separator(M950, shade(M600, 0.2)), 'footer_separator.png')
save(separator(shade(M600, 0.2), M950, 200), 'inworld_header_separator.png')
save(separator(M950, shade(M600, 0.2), 200), 'inworld_footer_separator.png')

# Toasts: the dark ones only (advancements, system messages, now playing). Recipe and tutorial toasts
# are light with dark text, so they stay vanilla.
def toast_panel(w, h, rim, seed):
    """Panel with cut corners: dark outline, a 1px rim, noisy midnight fill."""
    im = img(w, h)
    noisy_fill(im, (2, 2, w - 2, h - 2), M800, seed, 0.04)
    for x in range(1, w - 1):
        im.putpixel((x, 1), rgb(rim))
        im.putpixel((x, h - 2), rgb(shade(rim, -0.35)))
    for y in range(1, h - 1):
        im.putpixel((1, y), rgb(rim))
        im.putpixel((w - 2, y), rgb(shade(rim, -0.35)))
    for x in range(1, w - 1):
        im.putpixel((x, 0), rgb(M950))
        im.putpixel((x, h - 1), rgb(M950))
    for y in range(1, h - 1):
        im.putpixel((0, y), rgb(M950))
        im.putpixel((w - 1, y), rgb(M950))
    for cx, cy in ((1, 1), (w - 2, 1), (1, h - 2), (w - 2, h - 2)):
        im.putpixel((cx, cy), rgb(M950))
    return im


T = 'sprites/toast/'
save(toast_panel(160, 32, M600, 30), T + 'advancement.png')
save(toast_panel(160, 32, M600, 31), T + 'now_playing.png', nine(160, 32, 4))
system = toast_panel(160, 64, M600, 32)
for y in range(8, 18):  # the "!" in lantern gold, where vanilla has it
    for x in (8, 9):
        system.putpixel((x, y), rgb(LANTERN if x == 8 else LANTERN4))
for y in (20, 21):
    for x in (8, 9):
        system.putpixel((x, y), rgb(LANTERN if x == 8 else LANTERN4))
save(system, T + 'system.png', nine(160, 64, {'left': 17, 'top': 30, 'right': 4, 'bottom': 4}))

# McLauncher's own toast (advent doors): gold rim, and a pixel present for the icon.
MOD = os.path.join(HERE, '..', 'src', 'main', 'resources', 'assets', 'mclauncher', 'textures', 'gui', 'sprites', 'toast')
os.makedirs(MOD, exist_ok=True)
adv = toast_panel(160, 32, LANTERN4, 33)
adv.save(os.path.join(MOD, 'advent.png'))
with open(os.path.join(MOD, 'advent.png.mcmeta'), 'w') as f:
    json.dump({'gui': {'scaling': nine(160, 32, 4)}}, f)

RED, RED_D, RED_L = '#d6453d', '#9b2a2a', '#ef6a5f'
p = img(18, 18)
for y in range(7, 17):  # box
    for x in range(2, 16):
        c = RED_L if x == 2 else RED_D if x == 15 or y == 16 else RED
        p.putpixel((x, y), rgb(c))
for y in range(4, 8):  # lid, a bit wider
    for x in range(1, 17):
        c = RED_L if y == 4 or x == 1 else RED_D if y == 7 or x == 16 else RED
        p.putpixel((x, y), rgb(c))
for y in range(4, 17):  # ribbon
    p.putpixel((8, y), rgb(LANTERN))
    p.putpixel((9, y), rgb(LANTERN4))
for x in range(1, 17):
    if x not in (8, 9):
        p.putpixel((x, 5), rgb(LANTERN))
        p.putpixel((x, 6), rgb(LANTERN4))
for x, y in ((5, 1), (6, 1), (4, 2), (7, 2), (5, 3), (6, 3), (7, 3), (11, 1), (12, 1), (10, 2), (13, 2), (10, 3), (11, 3), (12, 3)):
    p.putpixel((x, y), rgb(LANTERN))  # bow loops
p.putpixel((8, 3), rgb(LANTERN4))
p.putpixel((9, 3), rgb(LANTERN4))
for x in range(1, 17):  # shadow under the box
    p.putpixel((x, 17), rgb(M950, 120))
p.save(os.path.join(MOD, 'present.png'))

print('Menu art written to', os.path.normpath(OUT))
