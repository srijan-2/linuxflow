# M4 results (2026-12-25)

Window drop feedback, card drag to reorder, card animations. **Not installed in the real session.**

| Acceptance (phase0 §11) | Result in headless Shell, virtual mouse |
|---|---|
| D1 target highlights and says where; invalid drop or Esc leaves the window | Pass |
| W4 reorder by drag: windows, name and id move together | Pass |
| A1 reorder slides; create/delete fade with their names; two quick moves settle | Pass as far as measurable (see below) |
| Overview closed or extension disabled mid-drag | Pass |

Passes at 1080p, 720p, and 1080p with Ubuntu Dock and Tiling Assistant. Run: `tests/run-all.sh`.

**Smoothness is not verified.** The headless Shell finishes a 1 s animation within 100 ms, so tests only check that
animations start from the right place, have the right duration (200 ms reorder) and end correctly. Judge the motion by eye.

**Fixed during M4**
- Cleanup errors from storing a position among a card's widgets.
- "New workspace" with the overview open raised an error inside GNOME (switched before the workspace was built).
- The reorder slide was silently skipped (animation started during layout).
- A drag ghost stayed on screen if the extension was disabled mid-drag.
- Draggable names stopped switching on click.

**Choices to confirm**
- Cards drag by **name**, not body, so that dragging inside a card always moves the window.
- Create/delete and switching animations are GNOME's own.

**Not covered:** real touchpad and gestures (M5), tiled-window moves (Tiling Assistant untiles them, known),
touchscreen drag, right-to-left layouts, `enable-animations` off, screen lock, your other extensions.
