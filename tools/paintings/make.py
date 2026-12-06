"""
La Gran Serie photo paintings.

Turns the photos in Cuadros_GRANSERIE/ (kept out of git) into Minecraft painting textures:
center crop to the painting's shape, shrink to PX pixels per block (vanilla paintings use 16), then cut the
colors down so it reads like Minecraft art. Writes:
  companion-mod/.../assets/mclauncher/textures/painting/<id>.png   (the client draws these)
  companion-mod/.../assets/mclauncher/lang/*.json                     (painting titles, added to every language)
  server-datapack/lgs-paintings/                                     (the server: which paintings exist, sizes, pool)
  Cuadros_GRANSERIE/_preview.png                                     (all of them, blown up, to look at)

Run: python tools/paintings/make.py            (PX=16)
     python tools/paintings/make.py 32         (sharper: 32 pixels per block)
"""
import json, sys
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
SRC = ROOT / 'Cuadros_GRANSERIE'
TEX = ROOT / 'companion-mod/src/main/resources/assets/mclauncher/textures/painting'
PACK = ROOT / 'server-datapack/lgs-paintings'
PX = int(sys.argv[1]) if len(sys.argv) > 1 else 16
COLORS = 48  # fewer colors = more "Minecraft"; raise if faces get muddy

# id, photo, width x height in blocks, title
PAINTINGS = [
    ('al_habir',        'Al-habir_mohammed_arech.png',          3, 4, 'Al-Habir Mohammed Arech'),
    ('perro_de_erik',   'Edit_realista_del_perro_de_erik.png',  4, 3, 'El perro de Erik'),
    ('makar_toilet',    'Makartoilet.png',                      2, 4, 'Makar Toilet'),
    ('arech_extra_panza', 'arech_extra_panza.png',              6, 8, 'Arech, extra panza'),
    ('arech_piramide',  'arech_piramide.png',                   2, 2, 'Arech en la pirámide'),
    ('daniel_corrida',  'daniel_corrida.jpg',                   2, 2, 'Daniel en la corrida'),
    ('gaviota',         'gaviota.png',                          1, 3, 'La gaviota'),
    ('javi_garci',      'javi_garci.jpg',                       2, 4, 'Javi Garci'),
    ('nacho_dentista',  'nacho_en_dentista.png',                3, 2, 'Nacho en el dentista'),
    ('uk_chopped',      'ukchopped.jpg',                        4, 3, 'UK chopped'),
]
# Vanilla paintings taken out of the random pool, so the photos (same sizes) come up instead.
DROP = {'skeleton', 'donkey_kong', 'backyard', 'pond', 'match', 'bust', 'stage', 'void'}
VANILLA = ['kebab', 'aztec', 'alban', 'aztec2', 'bomb', 'plant', 'wasteland', 'pool', 'courbet', 'sea', 'sunset', 'creebet',
           'wanderer', 'graham', 'match', 'bust', 'stage', 'void', 'skull_and_roses', 'wither', 'fighters', 'pointer', 'pigscene',
           'burning_skull', 'skeleton', 'donkey_kong', 'baroque', 'humble', 'meditative', 'prairie_ride', 'unpacked', 'backyard',
           'bouquet', 'cavebird', 'changing', 'cotan', 'endboss', 'fern', 'finding', 'lowmist', 'orb', 'owlemons', 'passage',
           'pond', 'sunflowers', 'tides', 'dennis']


def crop(img, w, h):
    """Center crop to the w:h shape."""
    iw, ih = img.size
    target = w / h
    if iw / ih > target:
        nw = round(ih * target)
        x = (iw - nw) // 2
        return img.crop((x, 0, x + nw, ih))
    nh = round(iw / target)
    y = (ih - nh) // 2
    return img.crop((0, y, iw, y + nh))


def pixelate(path, w, h):
    img = Image.open(path).convert('RGB')
    img = crop(img, w, h)
    img = img.resize((w * PX, h * PX), Image.Resampling.BOX)
    return img.quantize(colors=COLORS, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE).convert('RGB')


def main():
    TEX.mkdir(parents=True, exist_ok=True)
    (PACK / 'data/mclauncher/painting_variant').mkdir(parents=True, exist_ok=True)
    (PACK / 'data/minecraft/tags/painting_variant').mkdir(parents=True, exist_ok=True)
    lang = {}
    tiles = []
    for pid, file, w, h, title in PAINTINGS:
        img = pixelate(SRC / file, w, h)
        img.save(TEX / f'{pid}.png', optimize=True)
        tiles.append(img)
        (PACK / f'data/mclauncher/painting_variant/{pid}.json').write_text(json.dumps({
            'asset_id': f'mclauncher:{pid}',
            'width': w,
            'height': h,
            'title': {'translate': f'painting.mclauncher.{pid}.title', 'color': 'yellow'},
            'author': {'translate': 'painting.mclauncher.author', 'color': 'gray'},
        }, indent=2) + '\n', encoding='utf-8')
        lang[f'painting.mclauncher.{pid}.title'] = title
        print(f'{pid}: {w}x{h} blocks, {w * PX}x{h * PX} px')
    lang['painting.mclauncher.author'] = 'La Gran Serie'
    for f in (TEX.parent.parent / 'lang').glob('*.json'):
        d = json.loads(f.read_text(encoding='utf-8'))
        d.update(lang)
        f.write_text(json.dumps(d, indent=2, ensure_ascii=False) + '\n', encoding='utf-8')

    pool = [f'minecraft:{v}' for v in VANILLA if v not in DROP] + [f'mclauncher:{p[0]}' for p in PAINTINGS]
    (PACK / 'data/minecraft/tags/painting_variant/placeable.json').write_text(
        json.dumps({'replace': True, 'values': pool}, indent=2) + '\n', encoding='utf-8')
    (PACK / 'pack.mcmeta').write_text(json.dumps({'pack': {
        'description': 'La Gran Serie: photo paintings',
        'min_format': 121, 'max_format': 121}}, indent=2) + '\n', encoding='utf-8')

    # Preview: every painting blown up 6x, on a dark wall.
    scale = max(1, 96 // PX)
    pad = 12
    width = sum(t.width * scale for t in tiles) + pad * (len(tiles) + 1)
    height = max(t.height * scale for t in tiles) + pad * 2
    sheet = Image.new('RGB', (width, height), (40, 32, 28))
    x = pad
    for t in tiles:
        sheet.paste(t.resize((t.width * scale, t.height * scale), Image.Resampling.NEAREST), (x, pad))
        x += t.width * scale + pad
    sheet.save(SRC / '_preview.png')
    print(f'Dropped from the random pool: {", ".join(sorted(DROP))}')


if __name__ == '__main__':
    main()
