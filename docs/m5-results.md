# M5 results (2026-12-25)

Gestures, shortcuts, your extensions, accessibility. **Not installed in the real session.**

| Checked in the headless Shell, virtual keyboard | Result |
|---|---|
| GNOME shortcuts (Super, Super+PageUp/Down, Ctrl+Alt+arrows, move window) with Spaces on | Pass |
| GNOME gesture handlers: switch workspace, open and close overview | Pass (handlers driven directly, **no touchpad**) |
| Cards by keyboard only: focus, move, reorder, rename, delete, switch | Pass |
| Large text (1.5) with high contrast; animations off | Pass |
| Spaces' own tests with all your enabled extensions and their settings | Pass |

Added in M5: the keyboard access above, a visible focus ring, and names a screen reader can read (on cards and the
top-bar button). Spaces registers no gesture handlers of its own. Run: `tests/run-all.sh`.

**Your extensions**
- `sound-output-device-chooser` is out of date for GNOME 46 and `CustomizeClockOnLockScreen` is inactive outside the
  lock screen. Both show that state in your real session today, without Spaces.
- Clipboard indicator, AppIndicators, Ubuntu Dock, Tiling Assistant and User Themes ran alongside without errors.
- Tiling Assistant: a tiled window stays tiled when workspaces are reordered, but loses its tiling when moved to
  another workspace.
- Installed but disabled (Blur my Shell, Dash to Panel, Just Perfection, others): not tested.

Real-session checks are now in [checklist.md](checklist.md).
