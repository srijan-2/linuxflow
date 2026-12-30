# Design

## Character

**Smoked glass with one light in it.** Surfaces are calm, dark (or pale) slabs of glass: flat in the middle, rounded
at the rim.
Colour is scarce: the accent marks what is active, and nothing else. The recurring mark is the **lume**, a short bar of
accent light under or beside the active thing. It began as the bar under the active workspace card and means the same
everywhere: *you are here*.

Original by construction: no copied layouts, icons, fonts or assets. Icons are the system's symbolic icons, type is the
system font.

## The material (`src/ui/material.js`, `lens.js`, `backdrop.js`)

A copy of the windows and wallpaper behind a surface, blurred a little (`Shell.BlurEffect`), then one fragment shader:

- the rim bends it: it shows what lies just outside, pressed together, red a little more than blue;
- one light from above and to the left: a lip that catches it, a fainter one where it leaves, shade inside, a shadow;
- tint from the appearance and from what is underneath;
- adaptive transparency: brightness past a knee is pressed into what is left up to `LIMIT`, per pixel. Text and accents
  are chosen against that grey, so they hold over any wallpaper. The price: dark glass over white, and light glass over
  black, look nearly solid;
- thin, regular, thick by the surface's class; more light under the pointer or with the keyboard in it, less while pressed.

It sees windows and wallpaper only, never other Shell surfaces or GNOME's overview. On the lock screen it sees our own
copy of the picture (`lock/glass.js`). Frosted glass (more blur, painted surface) is the fallback: the setting
`optical` off, or power saver. High contrast and blur off have no glass at all.

## Tokens (`src/ui/tokens.js`)

| Token | Values |
|---|---|
| Radius | 8 chips · 12 rows and buttons · 18 popups · 26 large panels. Inner radius = outer radius − padding |
| Spacing | 4 · 8 · 12 · 16 · 24, nothing in between |
| Elevation | low (menus on surfaces) · normal (popups) · raised (modal panels). One shadow each |
| Type | small .85 · body 1 · title 1.15 bold · display 3.4 light. Relative, so text scaling works |
| Lume | 24 × 3 px, or 3 × 16 px upright |
| Time | quick 120 ms hover, press · normal 200 ms small moves · slow 320 ms large surfaces |

## Classes

`sp-surface`, `sp-surface-raised`, `sp-surface-low`, `sp-title`, `sp-text`, `sp-soft`, `sp-small`, `sp-display`,
`sp-lume`, `sp-accent`, `sp-separator`, `sp-button`, `sp-row`, `sp-entry`, `sp-chip`, `sp-badge`,
`sp-card` (a filled box on a surface). Colours only ever come
from these. Layout-only rules (sizes, padding) live in `stylesheet.css` under the module's own prefix, `sp-dock-…`.

## States

| State | Look |
|---|---|
| Hover | fill 8 % → 15 % |
| Pressed | fill 22 % |
| Keyboard focus | accent ring, always visible, never only a colour change of the text |
| Active / checked | accent fill on buttons, lume on everything else |
| Disabled | no fill, 45 % text |

## Rules

- Body text has at least 4.5:1 against the surface **over the worst wallpaper**; accent and icons 3:1 (tested in
  `tests/tokens.test.js`). High contrast makes surfaces opaque and edges strong.
- An effect needs a job: depth says what is on top, blur keeps text readable, motion says where something went.
- Every pointer action has a keyboard way and a name for screen readers.
- Say what happens in plain words. No exclamation marks, no "successfully".

## Motion

- Things move from where they are to where they belong. Nothing appears without a place it came from.
- Entering decelerates, leaving accelerates and is shorter. Large surfaces ≤ 320 ms, small ones ≤ 200 ms.
- Input is never blocked by an animation. A new action takes over from the current position.
- Follow the finger 1:1 during a gesture, settle after it.
- With animations turned off in GNOME, everything ends at once in its final state.
- Budget: under 8 ms per frame on the i7-1065G7 at 1080p, half of a 60 Hz frame.
