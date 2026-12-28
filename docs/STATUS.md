# Status

Resume here. Requirements and acceptance criteria are in [ROADMAP.md](ROADMAP.md), evidence levels in
[TESTING.md](TESTING.md).

States: **pending** · **implementing** · **integrated** (merged, tests pass) · **verified** (acceptance shown at the
level named) · **partial** · **experimental** · **blocked**.
Nothing here is verified on real hardware or in the real session unless the Evidence column says "hardware".

## Now

| Work | Where | State |
|---|---|---|
| Foundation: modules, theme, harness | main | done |
| Profiles (K) | main | merged |
| Glass (E), Flow (A11-A18), Motion (C) | main | merged |
| Depth desktop part (D1-D5) | main | merged |
| Dock, Command, Control, Tiling, Monitors | `.claude/worktrees/<name>`, branch `module/<name>` | implementing |
| Lock (D6-D10): packaging and lifecycle test only | main | implementing |
| Widgets | | pending, waits for Control's media code |
| Reviews: security, performance, visual, regression | | pending |
| Installer for two extensions, README, package | | pending |

Merge order: Glass → Flow → Motion → Depth → Dock → Command → Control → Tiling → Widgets → Lock → Monitors. After each
merge: `tests/run-all.sh together`, `core`, and the module's own test. The whole suite before a release.

## Baseline (2026-12-28)

v0.1.0 as handed over: 323 checks, all passed, 9 min 50 s, i7-1065G7. Installed copy identical to the repository.

## Ledger

### A · Spaces

| ID | State | Files | Evidence | Limits, remaining |
|---|---|---|---|---|
| A1-A10 core | verified | `workspaces.js` `shelf.js` `indicator.js` `extension.js` | nested: `shell-*.js`; hardware: works after enabling, new Chrome windows open per workspace (the user, 2026-12-25) | hardware checklist open; Spotify one-window behaviour not confirmed in real use |

| A11 recent workspace | verified | `modules/flow/recent.js` | nested `flow-switch.js` | shortcuts of Flow ship unset; the page suggests keys |
| A12 drag across the edge | verified | `modules/flow/edge.js` | nested `flow-edge.js`, virtual mouse, also with Tiling Assistant | real touchpad and mouse open |
| A13 app overview | verified | `modules/flow/appOverview.js` | nested `flow-apps.js`; 12 windows: median 2-3 ms a frame, single frames to 26 ms | its filter does not take input methods |
| A14 workspace search | verified | `modules/flow/search.js` | nested | a same-named app ranks first; "workspace mail" is direct |
| A15 app assignments | verified | `modules/flow/assign.js` | nested `flow-assign.js` | |
| A16 pinned windows | verified | `modules/flow.js` `shelf.js` | nested `flow-switch.js` | |
| A17 fullscreen workspaces (off) | verified | `modules/flow/fullscreen.js` | nested `flow-fullscreen.js`, also saving and restoring a profile meanwhile | needs "Keep empty workspaces"; lock only simulated |
| A18 recent-use order (off) | verified | `modules/flow/recent.js` | nested | |

### C · Motion

| ID | State | Files | Evidence | Limits, remaining |
|---|---|---|---|---|
| C1, C5 windows open, close, resize | verified | `modules/motion/windows.js` | nested `motion.js`, films looked at | |
| C2 minimise and restore | verified | `motion/minimise.js` `ribbon.js` | nested; ribbon 1.21 ms median, 2.56 ms 95 % a frame, GNOME 1.23 / 2.35 | closing a window while it is being restored jumps it to full size first; try on a real screen |
| C3 workspace switch | verified | `motion/workspaces.js` | nested, keyboard and simulated gestures, two monitors; 2.89 / 5.38 ms against GNOME's 1.85 / 3.35; one run under load had 8.13 at 95 % | real touchpad open |
| C4 overview | partial | same | nested | only its pace; the workspace strip and scrolling stay GNOME's |
| C6 launch light | verified | `motion/launch.js` | nested | left to the dock when that is on |
| C7 menus, banners, show desktop | verified | `motion/{popups,desktop}.js` | nested | quick settings submenus stay GNOME's |
| C8 robust | verified | `motion/wm.js` | nested: client killed, ten quick reversals, lock and off during an animation, 20 times on and off | a Mutter CRITICAL (`meta_wayland_buffer_process_damage`) once in each of two runs, cause not found |
| C9 options | verified | `prefs/motion.js` | nested | the speed also applies to GNOME's own animations |

### D · Depth and Lock

| ID | State | Files | Evidence | Limits, remaining |
|---|---|---|---|---|
| D1 foreground and depth map | verified | `modules/depth/helper/` | offline and nested with the real model, 4-6 s and up to 650 MB for a picture; setup once with a real download | the user runs `setup.sh`; needs Python 3.12 |
| D2 parallax | verified | `modules/depth.js` `depth/parallax.js` | nested; pointer 0.2 ms median, 0.7 ms 95 % a frame | "Zoom" pictures only; smoothness by eye open |
| D3 slow camera (off) | verified | same | nested; stops when covered, on battery, in the overview | video left out, see DEPTH.md |
| D4 light of the day (off) | verified | `depth/maths.js` `prepare.js` | nested with simulated clock and resume | real suspend open |
| D5 wallpaper per workspace | verified | `modules/depth.js` | nested, one and two monitors; GNOME's setting unchanged | Glass's accent follows GNOME's wallpaper |
| D6-D9 lock screen | pending | `lock/` | | |
| D10 lock security | partial | `lock/extension.js` | nested `tests/lock.js`: runs only while locked, GNOME's prompt and focus | everything with content still to come; real lock open |

### E · Glass

| ID | State | Files | Evidence | Limits, remaining |
|---|---|---|---|---|
| E1 GNOME surfaces | verified | `modules/glass/native.js` | nested `glass.js`, Yaru and stock theme, dark, light, high contrast | dialogs are not blurred: GNOME dims behind them |
| E2 blur | verified | `ui/backdrop.js` | nested; median 1.68 to 1.89 ms a frame at 1080p, worst frame 13 ms | shows windows and wallpaper only; one monitor and scale 1 tested |
| E3 adaptive panel | verified | `modules/glass/panel.js` | nested, windows moved by code | drag by pointer not tried |
| E4 wallpaper accent | verified | `modules/glass/{colors,wallpaper}.js` | nested and `glass.test.js` | 80 MB limit and separate light/dark pictures untested |
| E5 large text, small screen | verified | | nested 1.5 text at 1280x720 | dark only |
| E6 consistent components | verified | `ui/tokens.js` | nested, component sheet looked at in three variants | |

### K · Profiles

| ID | State | Files | Evidence | Limits, remaining |
|---|---|---|---|---|
| K1 several profiles | verified | `session.js` `store.js` `prefs/profiles.js` `indicator.js` | nested `modules/profiles.js` | |
| K2 contents | partial | `placing.js` `layout.js` | nested | tiling and assignments need their modules to call `session.addPart` |
| K3 switching | verified | `session.js` `placing.js` | nested | |
| K4 progress, cancel, retry | verified | `report.js` `session.js` | nested | |
| K5 no duplicates | verified | `session.js` | nested; ten GNOME apps by a one-off script | an app without StartupNotify started moments before a restore can start twice; not tried: Firefox, VS Code, snaps, Electron, tray apps |
| K6 missing app, resolution, monitor | verified | `placing.js` | nested, two virtual monitors | un-maximising after a restore does not give the old size |
| K7 import, export | verified | `layout.js` `store.js` | offline hostile inputs, nested import dialog | the export dialog itself was not driven |
| K8 login restore | verified | `session.js` | simulated logins | real login open |
