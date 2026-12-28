# Depth

Wallpapers whose near parts move against the far ones, light that follows the day, and a wallpaper per workspace.
Module `depth` (`src/modules/depth.js`, `src/modules/depth/`), off by default.

```
picture ──► prepare.js (gjs) ──► ~/.cache/spaces/light/<key>/   day, dawn, dusk, night, each also small
        └─► helper/cut.py ─────► ~/.cache/spaces/depth/<hash>/  depth.png, foreground.png, meta.json
             (optional model)                 │
                     desktop: depth.png as a parallax shader    lock screen: foreground.png over the clock
```

## How it draws

- **GNOME's background actors stay.** The module overrides one method, `BackgroundManager._createBackgroundActor`, to
  hear of every background GNOME makes (desktop, overview, workspace switch), finds out which workspace it is for, and
  gives it another `Meta.Background`. Menus, desktop icons, round corners and culling keep working because nothing in
  the actor tree changes. GNOME's wallpaper settings are only read.
- **Movement** is a shader on the desktop's own background actor that looks every pixel up along the depth map. The same
  offset is used on the backgrounds that slide in and out, so nothing jumps. At rest the effect is off and the
  picture is GNOME's, pixel for pixel (measured difference 0).
- **Light** is not a shader: four finished pictures are made once and GNOME's own two-picture blend goes from one to the
  next in 60 steps an hour. That costs nothing per frame and is right everywhere, round corners included.
- **Pictures in memory**: full size for the active workspace and its neighbours, 384 pixels wide for all others.
- **With Glass**: its blur repeats the desktop including the moved wallpaper. Its accent colour follows GNOME's wallpaper,
  not the one of the workspace.
- **Cards** in the overview show the small pictures.

### Why a shader and not two layers

Both were tried on the same pictures at 1920×1080 with 16 px of movement.

| | Cut-out over a filled-in background | Depth shader (chosen) |
|---|---|---|
| At rest | visibly different: smudges where the fill shows through soft edges | identical to the wallpaper |
| Moving | light or dark fringe around the subject | background stretches a little next to the subject; no fringe, no hole |
| Depth | two flat cards | continuous, the ground tilts |
| Time per frame (headless, i7-1065G7) | median 0.5-2.0 ms, 95 % 2.2-2.5 ms | median 0.7-1.9 ms, 95 % 2.4-2.5 ms |
| Memory | two more screen-size pictures | one 960×540 grey map, one screen-size buffer while moving |

### Measured with ten different wallpapers

Nested Shell, one monitor 1920×1080, i7-1065G7, real depth model, `tests/modules/depth-look.js`. Time is the work per
frame, not smoothness on a screen. Memory is `RssAnon` plus what the graphics driver counts for the Shell.

| Work per frame: median / 95 % / longest | Without Depth | With Depth |
|---|---|---|
| Pointer moving over the desktop | 0.3 / 0.5 / 1.2 ms | 0.2 / 0.7 / 1.7 ms, one frame per movement step while it eases |
| Switching workspaces | 0.5 / 1.8 / 3.0 ms | 2.6 / 4.2 / 24 ms (the longest is a picture going to the graphics card) |
| Overview in and out | 1.4 / 2.7 / 5.2 ms | 0.4 / 7.3 / 13 ms |

| Memory | Shell + graphics |
|---|---|
| Without Depth | 115 + 228 MB |
| Ten wallpapers, three loaded | 124 + 250 MB |
| Right after visiting all ten workspaces | 149 + 445 MB, about 136 + 349 MB two switches later |
| Overview or app grid open with all ten | 168 + 645 MB, about 139 + 360 MB one switch after closing it |

## When it stands still

A window (or several together) covers all but 3 % of the monitor · fullscreen · overview · on battery (setting) ·
animations off · locked (the module is not running). Then no timer runs, the pointer is not followed and no frame is
painted for it. While the pointer rests, nothing is painted either. The slow camera moves at 30 frames per second.

## The depth model

Without it everything works, pictures are flat. To install it, run once (preferences show the exact path):

```
sh ~/.local/share/gnome-shell/extensions/spaces@antimatter-labs/modules/depth/helper/setup.sh
sh …/setup.sh --remove      deletes it and everything made with it
```

It creates a private Python environment and downloads the model into `~/.local/share/spaces/depth/` (65 MB to download,
160 MB on disk). Every file is checked against a fixed SHA-256. It needs Python 3.12, which Ubuntu 24.04 has. No `sudo`,
nothing outside that folder. Nothing else in Spaces downloads anything, and pictures never leave the computer.

| Part | Version | Licence |
|---|---|---|
| Depth-Anything-V2-Small, quantised ONNX ([source](https://huggingface.co/onnx-community/depth-anything-v2-small), fixed revision `4472b73`) | sha256 `fcf51f1b…f20d` | Apache-2.0 (the larger V2 models are not free for commercial use; do not swap them in) |
| onnxruntime | 1.20.1 | MIT |
| numpy | 1.26.4 | BSD-3-Clause |
| Pillow | 11.1.0 | MIT-CMU |
| pip, only used during setup | 26.3.1 | MIT |

The helper runs once per picture and screen size: `nice 19`, two threads, one at a time, stopped after 120 s or when the
module is switched off, 4-6 s and about 650 MB of memory on the i7-1065G7. It refuses files over 200 MB, pictures over
120 megapixels and anything Pillow cannot read. It ships inside the extension, as plain files next to the code that
calls it, because `package.sh` then needs no special case and versions cannot drift apart.

## Files for the lock screen

### `~/.cache/spaces/depth/current.json`

What the primary monitor shows now. Written by the module when that changes, kept when the screen locks, deleted
when the module is switched off. Missing, `{"version": 1}` or another version: show GNOME's own background.

| Key | |
|---|---|
| `version` | 1 |
| `picture` | path of the original picture |
| `files` | two paths to draw, the picture in the current light; both the same outside transitions. By day the original file itself, so of any size: place it like the cut-out below |
| `blend` | 0..1, how much of the second is mixed over the first |
| `depth` | folder with the files below, or `null` |

### `~/.cache/spaces/depth/<hash>/`

`<hash>` covers format version, screen size and content of the picture, so a folder never changes: it is complete or
not there. The caches are limited (depth 300 MB, light 400 MB, oldest use goes first): read files when needed and cope
with a missing folder. `links/<key>` are for the module only.

| File | |
|---|---|
| `foreground.png` | the picture with everything behind the cut transparent, same size as `size`. **Absent if the picture has no clear layers** or the subject would hide more than 45 % of the clock area |
| `depth.png` | grey, half of `size`: square root of relative nearness, 0 far, 255 near, edges widened by 2 px. For parallax, not for cutting |
| `meta.json` | below |

| Key in `meta.json` | |
|---|---|
| `version` | 1 |
| `size` | `[w, h]` of the whole picture, scaled down to just cover `screen` |
| `screen` | `[W, H]` it was made for (largest width and height of all monitors, at most 2880) |
| `threshold` | where it was cut, 0..1 of nearness before the square root, or `null` without a cut-out |
| `clock.rect` | `[x1, y1, x2, y2]` as shares **of the picture**, the area the numbers below describe: the middle third of the screen, 10-34 % from the top |
| `clock.covered` | share of that area the foreground covers |
| `clock.brightness`, `clock.contrast` | mean and standard deviation of its luma, 0..1, **by day**; darken by the light if needed |
| `colours` | up to five, most frequent first, `#rrggbb` |
| `focal` | `[x, y]` as shares of the picture: centre of what is in front and detailed |

**Lining up**: draw `foreground.png` the way GNOME's "zoom" draws the wallpaper: scale by `max(W/w, H/h)` and centre.
`size` differs from the screen by an even number of pixels, so on a monitor of size `screen` that is scale 1 at a whole
pixel: `x = (W - w) / 2`, `y = (H - h) / 2`. The colours are those of the day; draw it with the same light as
`files`, for example by using `files` as the colour and only its alpha.

**Light**: gains per channel are in `GRADES` in `src/modules/depth/maths.js` if the cut-out is to be tinted instead.

## Limits

- Depth, light and per-workspace pictures need a single local picture with GNOME's "Zoom" style. Slideshows (`.xml`) and
  other styles are shown by GNOME as always, without them.
- A per-workspace file that is replaced under the same name is noticed at the next login or unlock.
- A workspace jumped to from far away starts with its small picture and sharpens when the file is loaded.
- Turning “workspaces on all displays” on or off takes effect at the next workspace switch.
- Monitors of different sizes share one set of files, made for the largest.
- Pointer movement over a window is followed too; the wallpaper around it moves.

## Video wallpapers

Left out: GNOME Shell 46 offers no video actor, so a film would need either a second, fake desktop window from another
process, which breaks desktop icons, the overview and workspace switching, or decoding inside the Shell itself, where a
broken file could take the session down. Either way the whole screen would be decoded and painted all the time.
