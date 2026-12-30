# Status

Resume here. Requirements and acceptance criteria are in [ROADMAP.md](ROADMAP.md), evidence levels in
[TESTING.md](TESTING.md), speed in [PERFORMANCE.md](PERFORMANCE.md), security in [SECURITY.md](SECURITY.md).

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
| Command (H), Dock (F), Control (I), Tiling (G), Monitors (B), Lock (D6-D10) | main | merged |
| Widgets (J) | main | merged |
| Reviews: security and bugs of everything up to Control | main | done, findings fixed |
| Reviews: Tiling, Monitors, Lock, Widgets | main | done, findings fixed |
| Performance | main | measured, see [PERFORMANCE.md](PERFORMANCE.md) |
| Installer for two extensions, README, package | main | done |
| Whole suite on the final code (2026-12-30) | main | 63 parts and the speed test passed; four of the parts at the second try, after faults in the tests were corrected (commit 8a72094) |
| Optical glass (E7) | main, not committed | implemented; suite run on 2026-12-30: all parts passed, the last (`widgets`, `GLASS=1`) only when run again alone. Its check "it is drawn (every 2 s)" can see no paint on a quiet machine, also on commit 1345c34 |
| Next | the user | install, then [checklist.md](checklist.md): nothing of 0.2.0 has run in the real session |

72 rows below are verified, 6 partial (C4, F8, I4, I7, J2, J6), 6 experimental (Monitors), none blocked.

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
| A17 fullscreen workspaces (off) | verified | `modules/flow/fullscreen.js` | nested `flow-fullscreen.js`, also saving and restoring a profile meanwhile; with Monitors on in `monitors-others.js` | needs "Keep empty workspaces"; lock only simulated |
| A18 recent-use order (off) | verified | `modules/flow/recent.js` | nested | |

### B · Monitors (experimental, off)

Mutter 46 has one set of workspaces and one active one for all monitors. This moves windows between them so that it looks
otherwise; it is not independence. How, and what else was tried: [monitors-findings.md](monitors-findings.md).

| ID | State | Files | Evidence | Limits, remaining |
|---|---|---|---|---|
| B1 a workspace for each monitor | experimental | `modules/monitors.js` `monitors/plan.js` | nested, two and three virtual monitors, every frame compared; 300 random courses offline | other extensions see where GNOME keeps the windows |
| B2 monitor-aware switching | experimental | `monitors.js` `monitors/view.js` `flow/edge.js` | nested; swipes only by the tracker's signals | cards, indicator and overview swipes are about the main monitor |
| B3 moving windows across | experimental | same | nested | a window over two monitors goes with the larger part |
| B4 identity and reconnect | experimental | `monitors/plan.js` | nested, through Mutter's display configuration | a real cable open |
| B5 one monitor | experimental | `monitors.js` | nested | |
| B6 off | experimental | `monitors/setting.js` | nested: switched off, lock, start after a crash (called directly); uninstall without a Shell | |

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
| D6 lock: clock in the picture | verified | `lock/{face,picture,readable}.js` | nested `lock-look.js`; digits at least 3.2 : 1 and small text 4.5 : 1 over 20 pictures | behind the foreground only with the Depth module and its model |
| D7 lock: styles | verified | `lock/clock.js` `prefs/lock.js` | nested, four styles, large text, high contrast | no preview in the preferences |
| D8 lock: media | verified | `lock/media.js` | nested with fake players, also 200 new titles a second and 300 players | paused players are shown too; a real player open |
| D9 lock: continuity | verified | `lock/picture.js` | nested, filmed | unlocking without the prompt shows GNOME's blurred clock for a moment |
| D10 lock security | verified | `lock/{extension,guard}.js` | reviewed, see SECURITY.md; nested: prompt and whole screen without a differing pixel, 30 locks in a row, errors at start, in callbacks and in `disable()` each leave GNOME's lock screen, damaged picture files a plain clock, wrong and right password against a stand-in for GDM | real password, fingerprint, suspend open |
| D11 lock: glass clock, large media view, notes, parallax | partial | `lock/{glass,immersive,art,status,face}.js` | nested `lock-immersive.js` at 1080p, pictures looked at; reviewed for security, rendering and looks | no animated artwork: MPRIS names none; real player, real photos, scale 2, two monitors, touch, a real screen untested |

### E · Glass

| ID | State | Files | Evidence | Limits, remaining |
|---|---|---|---|---|
| E1 GNOME surfaces | verified | `modules/glass/native.js` | nested `glass.js`, Yaru and stock theme, dark, light, high contrast | dialogs are not blurred: GNOME dims behind them |
| E2 blur | verified | `ui/backdrop.js` | nested; median 1.68 to 1.89 ms a frame at 1080p, worst frame 13 ms | shows windows and wallpaper only; one monitor and scale 1 tested |
| E3 adaptive panel | verified | `modules/glass/panel.js` | nested, windows moved by code | drag by pointer not tried |
| E4 wallpaper accent | verified | `modules/glass/{colors,wallpaper}.js` | nested and `glass.test.js` | 80 MB limit and separate light/dark pictures untested |
| E5 large text, small screen | verified | | nested 1.5 text at 1280x720 | dark only |
| E6 consistent components | verified | `ui/tokens.js` | nested, component sheet looked at in three variants | |
| E7 optical glass | partial | `ui/{material,lens,backdrop}.js` `lock/glass.js` | nested `material.js` `material-perf.js`, five wallpapers, dark and light; numbers in [PERFORMANCE.md](PERFORMANCE.md) | none in GNOME's overview (flat grey behind), on dialogs or desktop widgets; dock glass stretches while icons magnify; a shader that does not compile raises no error in JavaScript; real screen, scale 2, two monitors, the power saver switch untested |

### F · Dock

| ID | State | Files | Evidence | Limits, remaining |
|---|---|---|---|---|
| F1 one dock | verified | `modules/dock.js` `dock/rivals.js` | nested with Ubuntu Dock and Dash to Panel; uninstall without a Shell gives the other dock back | Dash to Dock handled, not run |
| F2 icons grow | verified | `dock/bar.js` `dock/logic.js` | nested, filmed; 8 icons 1.53 / 2.45 ms a frame, 28 icons with blur 4.21 / 7.40 ms | feel on a real touchpad open |
| F3 launch, running, active | verified | `dock/item.js` | nested, filmed | |
| F4 badges | verified | `dock/badges.js` | nested with a fake sender | lost at a screen lock until the app reports again; the urgent hop was not filmed |
| F5 previews | verified | `dock/previews.js` | nested | |
| F6 auto-hide | verified | `dock/surroundings.js` | nested, virtual mouse | pens and virtual machines cannot push the edge, Ctrl+Alt+Tab works |
| F7 workspace-aware | verified | `dock/bar.js` | nested | |
| F8 pin, reorder, menu, assign | partial | `dock/bar.js` | nested | files cannot be dropped on icons; unpinning is in the menu only |
| F9 position, size, keyboard | verified | `dock/bar.js` | nested, three edges, up to 28 icons | primary monitor only; more than about 60 icons do not fit; no long press for touch |

### G · Tiling

| ID | State | Files | Evidence | Limits, remaining |
|---|---|---|---|---|
| G1 targets | verified | `modules/tiling.js` `tiling/drag.js` | nested, virtual mouse, two monitors, beside Flow's edge drag; a monitor unplugged with a window in the hand | touch, scale 2 and right-to-left untested |
| G2 shortcuts, restore | verified | `tiling.js` `tiling/tiles.js` | nested; left, right and restore on GNOME's keys | the others ship unset, the page suggests keys; no thirds |
| G3 side by side | verified | `tiling/chooser.js` | nested, keyboard and mouse | |
| G4 shared divider | verified | `tiling/resize.js` `tiling/geometry.js` | nested, 20 drags without drift; three windows 5.7 / 18.7 ms a frame, other tests running | Mutter does not tell minimum sizes: a stubborn window makes its neighbour give way 0.4 s later |
| G5 groups | verified | `tiling/tiles.js` | nested, also over unplugging, locking, pinning and fullscreen (`tiling-unplug.js`) | |
| G6 arrangements last | verified | `tiling/tiles.js` through `session.addPart` | nested, saved at 1920x1080, restored at 1280x720 | |
| G7 switcher for here | verified | `tiling/switcher.js` | nested | ships without a shortcut |
| G8 with Tiling Assistant | verified | `tiling/{rival,taken}.js` | nested with Ubuntu's, and a real click in the preferences | the one from extensions.gnome.org in unit tests only |

### H · Command

| ID | State | Files | Evidence | Limits, remaining |
|---|---|---|---|---|
| H1 opens at once | verified | `modules/command.js` `command/palette.js` | nested; shortcut to first frame 44 to 53 ms | |
| H2 apps, windows, workspaces, profiles, actions | verified | `command/{sources,rank}.js` | nested and `command.test.js` | 13.5 ms of work per key (median), 28 ms the slowest, with 95 entries of apps |
| H3 files, settings | verified | `command/search.js` | nested with a fake search provider | real providers open |
| H4 calculator | verified | `command/calc.js` | offline and nested | |
| H5 clipboard history (off) | verified | `command/clipboard.js` | nested with a real client that marks a secret, also after it quits | an app that does not mark its secrets is not recognised |
| H6 own commands | verified | `command/commands.js` `prefs/command.js` | nested; argument lists, no shell | |
| H7 confirmation | verified | `command/palette.js` | nested | |

### I · Control

| ID | State | Files | Evidence | Limits, remaining |
|---|---|---|---|---|
| I1 quick settings | verified | | GNOME's own, nothing replaced | |
| I2 focus mode | verified | `control/{focus,quiet}.js` | nested: timer, lock, logout, crash, switched off, the user's own change | real suspend open; dims windows, hides nothing else |
| I3 battery | verified | `control/battery.js` | nested with a fake battery | the real one open |
| I4 media | partial | `control/media.js` | nested with fake players | no progress bar |
| I5 on-screen displays | verified | `control/osd.js` | nested, two monitors, with and without Glass | |
| I6 notifications | verified | `control/notifications.js` | nested | a group opens without motion |
| I7 audio devices | partial | `control/devices.js` | nested with stand-in menu items | never run against real sound devices |

### J · Widgets

| ID | State | Files | Evidence | Limits, remaining |
|---|---|---|---|---|
| J1 clock, calendar, battery, media, system | verified | `modules/widgets.js` `widgets/{clock,battery,media,system}.js` | nested with mocks | long lines are cut at large text; no blur behind a widget; after a suspend without a lock the time can be a minute old |
| J2 weather (off) | partial | `widgets/weather.js` | nested with a fake client; the real one is that of GNOME's date menu | GNOME's real weather service never asked |
| J3 reminders | verified | `widgets/reminders.js` | nested with a mock calendar service | another month open in GNOME's date menu may empty it for a while; a real calendar open |
| J4 units and ports | verified | `widgets/services.js` | nested with a mock systemd that behaves like the real one when a unit is read; its one question asked once of the real one by hand | looks only at the user's units and 127.0.0.1; not run against a real unit that comes and goes |
| J5 edit mode | verified | `widgets/edit.js` | nested, mouse and keyboard, also at 1280x720, ended in the middle of a drag, and with its screen unplugged | no dragging by touch |
| J6 quiet | partial | `modules/widgets.js` | nested: no timer and no paint while nobody can see them; news from battery, players, calendar and units is still taken in | with desktop icons (ding) not tested: its window would probably take the clicks; scale 2 not tested |

### K · Profiles

| ID | State | Files | Evidence | Limits, remaining |
|---|---|---|---|---|
| K1 several profiles | verified | `session.js` `store.js` `prefs/profiles.js` `indicator.js` | nested `modules/profiles.js` | |
| K2 contents | verified | `placing.js` `layout.js` `tiling/tiles.js` | nested, with tiles and groups | app assignments are settings, the same for all profiles |
| K3 switching | verified | `session.js` `placing.js` | nested | |
| K4 progress, cancel, retry | verified | `report.js` `session.js` | nested | |
| K5 no duplicates | verified | `session.js` | nested; ten GNOME apps by a one-off script | an app without StartupNotify started moments before a restore can start twice; not tried: Firefox, VS Code, snaps, Electron, tray apps |
| K6 missing app, resolution, monitor | verified | `placing.js` | nested, two virtual monitors | un-maximising after a restore does not give the old size |
| K7 import, export | verified | `layout.js` `store.js` | offline hostile inputs, nested import dialog | the export dialog itself was not driven |
| K8 login restore | verified | `session.js` | simulated logins | real login open |
