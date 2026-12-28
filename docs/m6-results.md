# M6 results (2026-12-25)

> History. Since then there are several named profiles, Retry, and a new report box: see STATUS.md, part K.

Manual save and restore of the layout. **Not installed in the real session.**

Tested in the headless Shell with stand-in GTK apps: save at 1080p, then a second Shell at 720p (stands in for a
reboot). Run: `tests/run-all.sh`.

| Acceptance | Result |
|---|---|
| R1 save records each window: app, workspace, place, state; file is mode 0600 | Pass |
| R2 missing apps started once; running apps not started again; missing app and silent app reported, others continue | Pass |
| R4 Stop (clicked) halts; each entry is shown as restored, partial or failed | Pass ("partial" never occurred in the test) |
| Maximised, minimised, tiled-size and multi-window apps; deleted and reordered workspaces | Pass |
| Damaged file set aside as `.bak`; disable during a restore | Pass |

**How it behaves**
- One saved layout. Saving again asks before replacing it. No named layouts.
- An app's windows are placed after 1.5 s without new ones; after 30 s it is reported as failed.
- Screen lock stops a running restore.
- No "Retry" button: run Restore again; it adopts what is already open.
- The report box sits top right and can cover the last card until dismissed.
- Uninstall leaves `~/.local/share/spaces/` (layout and settings backup).

**Not verified:** any of your real apps (snaps, Firefox, VS Code, Android Studio, single-instance tray apps), a real
reboot, Tiling Assistant during restore, keyboard use of the report box's button (the menu has "Stop restoring").
An app the Shell cannot identify is saved but cannot be reopened; the save notification counts these.
