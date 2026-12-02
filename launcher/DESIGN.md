# McLauncher design system

A snowy night lit by warm lamps. The launcher looks like a window onto a Christmas village.
Tokens live in `src/renderer/styles/tokens.css`. This file explains how to use them.

## Rule one: pixels only for Minecraft things

Pixel art is used only where it stands for Minecraft itself:

- the Santa creeper logo, the snowy grass block server icon, player heads and the 3D skin
- the PLAY button (Press Start 2P label, beveled green like an in-game button)
- the mod list bullets, the optional 3D village

Everything Christmas is smooth vector art: the tree, the C9 string lights, frost, mountains, snow, embers.
Don't mix: no pixel font in body text, no smooth gradients on pixel icons.

## Color

One dark theme. Text contrast is checked against `--midnight-900` (#0b1630).

| Token | Hex | Use |
| --- | --- | --- |
| `--midnight-900` | #0b1630 | App background |
| `--midnight-800` | #13234a | Raised surfaces, doors |
| `--snow-50` | #eef3fb | Primary text (16:1) |
| `--snow-200` | #b9c6dc | Secondary text (7.9:1) |
| `--snow-400` | #8193b2 | Muted text, inactive tabs (4.6:1). Never below 13px. |
| `--lantern-400` | #ffc45c | Warm accent: active tab, focus ring, primary buttons, today's door |
| `--holly-500` | #c8323c | Christmas red: Santa hat, SIGN IN state, errors (`--holly-400` for error text) |
| `--creeper-500` | #4caf3f | Minecraft green: PLAY, online status, checkboxes |
| `--frost-300` | #9fd3ff | Cold light: links, borders (at low alpha), frost |

Roles (`--text`, `--text-2`, `--text-3`, `--accent`, `--danger`, `--ok`, `--surface`, `--border`) map onto these.
Use roles in components, raw scale steps only in the scene.

Dark-mode notes:

- Surfaces are translucent midnight with a blur (`.glass`), so the scene glows through. On Fast graphics
  the blur is off and surfaces turn nearly opaque (`--surface-strong`).
- Elevation is shown by lighter borders and deeper shadows, not by lighter fills.
- Saturated colors (green, red, gold) appear only on small areas or on buttons. Large areas stay midnight.
- Status never relies on color alone: the dot is paired with words ("Server is asleep", "3 of 20 online").

## Type

Three families, each with one job:

| Family | Role |
| --- | --- |
| Fraunces (variable, `SOFT` 60–100, `WONK` on the hero) | Titles. Festive, soft serif. |
| Nunito (variable) | Body, labels, controls. Rounded and friendly. |
| Press Start 2P | Only the PLAY label, pixel accents. |

Fraunces titles with a rounded body tested well together. If they ever clash, keep Fraunces and swap
Nunito for a plainer sans (Segoe UI is already the fallback).

### Scale

Minor third (1.2) from 15px, rounded to whole pixels.

| Token | Size | Line height | Style | Used for |
| --- | --- | --- | --- | --- |
| `--fs-60` | 60px | 1.05 (64px) | `.display` wide | Hero title on windows ≥ 1440px |
| `--fs-48` | 48px | 1.05 (52px) | `.display` | Hero title |
| `--fs-36` | 36px | 1.05 (40px) | `.display` compact | Hero title on windows < 1060px |
| `--fs-30` | 30px | 1.2 (36px) | `.display-sm` | Dialog titles (sign in) |
| `--fs-24` | 24px | 1.2 (28px) | `.title` | Panel titles, advent door numbers |
| `--fs-21` | 21px | 1.14 (24px) | — | Today's event, advent detail title |
| `--fs-18` | 18px | 1.33 (24px) | `.title-sm` | Settings groups, hero subline, PLAY label |
| `--fs-15` | 15px | 1.6 (24px) | body | Body text, tabs, buttons |
| `--fs-13` | 13px | 1.54 (20px) | `.small` | Captions, status pill, ghost buttons |
| `--fs-12` | 12px | 1.33 (16px) | — | Fine print: version line, music title |

### Hierarchy

1. Hero title (one per screen, only on Play).
2. Panel or dialog title (Fraunces 24/30).
3. Group title (Fraunces 18).
4. Body (Nunito 15, `--text`), then secondary (`--text-2`), then meta (13px, `--text-3`).

Weights: Nunito 600 for labels, 700 for tabs and buttons, 800 for the profile name and primary buttons.
Sentence case everywhere. No all-caps labels. The only uppercase text is the pixel PLAY label, which imitates the game.

Measure: body copy stays under 64ch (`.prose`).

## Space and the baseline

Everything sits on a 4px baseline. Line heights above all land on multiples of 4.
Spacing steps: 4, 8, 12, 16, 20, 24, 32, 40, 48, 64 (`--s-1` … `--s-16`).

- Inside controls: 8–12px.
- Between related items: 8–16px.
- Between groups: 20–24px (settings groups add a divider).
- Panel padding: 24px top, 32px sides.

## Layout grid

```
┌──────────────────────── titlebar 36 ───────────────────────────┐
│rail│ tabs 52                                                    │
│ 76 ├────────────────────────────────────────────────────────────┤
│    │ view: scene + lights + one page                            │
│logo│   hero copy (left)     tree (55%)     player               │
│srv │   today card (bottom left)                                 │
│    ├────────────────────────────────────────────────────────────┤
│gear│ playbar 84: profile │ PLAY + version │ music              │
└────┴────────────────────────────────────────────────────────────┘
```

- Page gutter: 32px, 24px when compact, 48px when wide.
- Panels are centered with `--panel-max` (1040px, 1180px wide).
- The playbar is a 3-column grid (`1fr auto 1fr`) so PLAY is always centered.

### Breakpoints

| Window | Changes |
| --- | --- |
| < 960px wide | Music title and "Switch account" hidden; icons stay |
| < 1060px wide (compact) | Rail 64, tabs 48, playbar 76, gutter 24, hero title 36, friends panel stacks |
| ≥ 1440px (wide) | Gutter 48, hero title 60, wider panels |
| < 680px tall | Today card hidden, hero moves up |

Minimum window is 900 × 600. The scene uses container query units (`cqw`, `cqh`) so the tree, player
and village scale with the view, not the window.

## Motion

- Ambient motion is slow and continuous (snow, twinkles, string-light chase, village rotation).
- UI motion answers an action: tab underline slides, panels rise 8px, drawer slides in.
- Durations: 120ms (hover), 240ms (panels), 480ms (scene dimming).
- `prefers-reduced-motion` stops twinkles, chases, parallax and rotation, and thins the snow.

## Graphics levels

- **Fancy**: everything, including the 3D village.
- **Fast**: 80 snowflakes, fewer embers, no blur, no village, no twinkle animations.
- **Auto** picks Fast on PCs with 4 or fewer CPU threads or 4 GB of memory or less.

## Removing the 3D village

The village is optional by design. To turn it off for everyone, set `world3d: false` in
`DEFAULT_SETTINGS` (`src/shared/config.ts`). To delete it, remove `src/renderer/scene/world3d.ts` and
the dynamic import in `applyGraphics()` in `src/renderer/main.ts`. Nothing else depends on it.

## Sound

Synthesized with Web Audio (no sound files): stone-button clicks (on click only, never on hover), a bell jingle on
sign-in, a chime when the game starts, a creeper hiss and blast on the logo, wooden ticks while a case strip spins,
and a reveal chord that grows with rarity. Music files go in `resources/music/`
(only songs you have the rights to share).

## Cases, items and cards (`styles/cases.css`)

- **Rarity is a color, passed as `--r`:** common `#b9c6dc`, uncommon `#5fcf6a`, rare `#4da3ff`, epic `#b06bff`,
  legendary `#ffc23d`. Tiles show it as a bottom bar and a soft inner glow; legendary adds an outer glow.
  The colors live in `modpack/cosmetics/catalog.json`, not in CSS.
- **Case colors arrive as `--a` / `--b`.** Doors show a small gem in them; the best case's doors get a gold rim.
  The present in the door detail is drawn in CSS, not pixels: it is decoration, not a Minecraft block.
- **Item art is Minecraft art** (cape textures, hat icons) and keeps `image-rendering: pixelated`. Everything
  around it (tiles, cards, the strip) follows the smooth UI rules above.
- **Profile cards** follow the Discord shape: banner (card item: gradient + pattern), head overlapping it,
  colored name, what they wear, item count and best find. Friends see everyone's; you see yours from the play bar.
- **Case opening** is the one big moment: a strip slows down over about 6 seconds, then the winner scales up,
  the rest dim, and a rarity flash fills the screen. Skip and Escape jump to the end. Reduced motion cuts it to 0.9 s.

## Layout from dev tools

Scene pieces and tabs can be hidden or reordered by YesDrip's dev tools. The shared default comes from
`content.json` -> `"ui": { "hide": [...], "tabs": [...] }`. Element ids are listed in `src/renderer/devtools.ts`.
