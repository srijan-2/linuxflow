# M0 spike results (2026-12-25)

**Verdict: go.** The architecture in `phase0-report.md` holds. Run any spike with `spikes/run.sh spikeN.js`.

## 1. Isolated test Shell: works

Headless GNOME Shell 46 with its own HOME, XDG dirs, D-Bus and dconf, real Wayland test windows, and in-Shell screenshots (`spikes/out/`). Your settings read the same afterwards. It has no touchpad, pointer or your installed extensions.

The runner must wait for `Main.layoutManager._startingUp` to clear: extensions load asynchronously and can miss `startup-complete` (seen once, the run hung).

## 2. Workspace strip patch: works

| Check | Result |
|---|---|
| Card width | 73 px native → 200 px (1–4 workspaces), 185 px (10) |
| Names under cards | Shown |
| 1 workspace | Strip visible |
| 10 workspaces | All on screen (8–1912 px) |
| Close and reopen overview | Patch holds |
| Revert | Back to 73 px, native layout |

Two things the real code must do:
- Shrink `_maxThumbnailScale` to fit during allocation, or GNOME's centring pushes the last card off screen.
- Raise the instance's `maxThumbnailScale` by the label height, because the overview caps the strip with it. Label positions are strip-local.

## 3. Static workspaces and semantics

| Question | Result |
|---|---|
| Turn dynamic off directly (stored count 2) | **Windows from workspaces 2 and 3 merged** |
| Set `num-workspaces` first, then turn off | Layout preserved, plus dynamic mode's trailing empty one (M1 should remove it) |
| Append / remove in static mode | `num-workspaces` follows both |
| Reorder | Same JS object; windows move with it; no window `workspace-changed` signal, so Tiling Assistant is not triggered |
| Names on reorder or delete | **Do not move.** Spaces must rewrite them |
| Delete middle / first | Windows go to previous / next workspace |
| Move maximized, fullscreen, minimized | State and rectangle preserved (no Tiling Assistant present) |
| Limit | 36 workspaces |

## 4. Snap window identifiers: partly confirmed

- Shell's usage history already matches `firefox_firefox.desktop`, `thunderbird_thunderbird.desktop`, `spotify_spotify.desktop`.
- Unconfirmed: Telegram, Todoist, Postman, Android Studio. Their launchers declare `TelegramDesktop`, `todoist`, `Postman`, `jetbrains-studio`; whether windows report the same is unknown.
- To confirm (needed before M6): open those apps, press Alt+F2, type `lg`, paste the line in `spikes/window-ids.js` into the Evaluator. It logs app IDs and window classes to the journal, no titles. Read with `journalctl --user -g SPACES-IDS`.
- An app the Shell cannot match gets a `window:N` ID; it can be saved but not relaunched.

## Not covered by M0

Dragging onto the patched cards, card animations during create/delete, Ubuntu Dock and Tiling Assistant alongside the patch, touchpad gestures, lock/unlock cycles, restore.
