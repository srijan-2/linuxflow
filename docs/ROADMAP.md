# Roadmap

What each part must do, how we know it does, and what it depends on. State is in [STATUS.md](STATUS.md).

```
foundation (modules, theme, harness)
 ├─ Glass ──────────┬─ Dock ── Command ─┐
 ├─ Motion ─────────┤                   │
 ├─ Profiles (K) ───┼─ Tiling           ├─ review: security, performance, visual, regression ─ package
 ├─ Flow (A) ───────┼─ Control          │
 └─ Depth ── Lock ──┴─ Widgets, Monitors┘
```

All modules are independent at run time; the arrows only order the work. Every module also meets "Every module test
covers" in [TESTING.md](TESTING.md).

## A · Spaces and Flow (`modules/flow.js`)

Core features A1–A10 (live previews, names, create/delete/rename/reorder/switch, empty workspaces persist, window drag
and drop, active marker, responsive overview, keyboard, gestures, one-window apps) exist since v0.1 and stay as they are.

| ID | Requirement | Accepted when |
|---|---|---|
| A11 | Recent workspace switching | A shortcut goes to the previous workspace, again to come back; survives reorder and delete |
| A12 | Edge dragging | Holding a dragged window at the left/right screen edge for a moment switches workspace and takes the window along; leaving early does nothing; does not fight tiling at the edge (delay is longer than snapping, a visible hint shows progress) |
| A13 | App grouping and app overview | A shortcut shows only the focused app's windows, from all workspaces, as live previews with workspace names; pick by mouse or keyboard; Esc leaves everything as it was |
| A14 | Workspace search | Typing a workspace name in the overview offers it; Enter switches |
| A15 | App to workspace assignment | New windows of an assigned app open on its workspace (stored by id). Assign from the window or in preferences. Dialogs follow their parent. Restoring a layout wins over assignment. Option: follow the window or stay |
| A16 | Sticky windows | A shortcut toggles "on all workspaces"; cards show it |
| A17 | Fullscreen workspaces | Opt-in: a window going fullscreen gets its own workspace next to its old one, and goes back when it leaves fullscreen or closes; the temporary workspace is removed; nothing else moves |
| A18 | Recent-use order | Opt-in: a workspace used for a few seconds moves to the front, never while the overview or a gesture is active |

## B · Monitors (`modules/monitors.js`, experimental)

Find out first, in the headless Shell with two virtual monitors, what Mutter 46 allows; write it down in DECISIONS.md.

| ID | Requirement | Accepted when |
|---|---|---|
| B1 | Per-monitor workspaces | Switching on one monitor leaves the other's windows where they are. Named honestly for what it is |
| B2 | Monitor-aware switching | Shortcuts and swipes act on the monitor under the pointer |
| B3 | Moving windows across | Keeps the window visible on the target monitor's current workspace |
| B4 | Identity and reconnect | Monitors known by connector + vendor + product + serial; unplug and replug restores each window's monitor and place |
| B5 | One monitor | Behaves exactly like Spaces without this module |
| B6 | Off | All windows are reachable on ordinary workspaces |

## C · Motion (`modules/motion.js`, `ui/motion.js`)

| ID | Requirement | Accepted when |
|---|---|---|
| C1 | Window open and close | Own animation; dialogs grow from their parent |
| C2 | Minimise and restore | An original deforming effect towards the real target (dock icon, card or panel). Interruptible: restore during minimise turns around |
| C3 | Workspace switching | Depth and pacing of its own, still follows the gesture 1:1 |
| C4 | Workspace create, remove, reorder; overview enter and exit | Consistent curves and times |
| C5 | Fullscreen, maximise, snap | One continuous size change, no flash of the final size |
| C6 | App launch feedback | Something moves within 100 ms of a launch |
| C7 | Menus, notifications, quick settings, show desktop | Same language |
| C8 | Safety | Killing a window, switching workspace, locking or turning the module off in the middle never leaves a hidden, frozen or displaced window |
| C9 | Settings | Speed and minimise style; each group can be left to GNOME |

## D · Depth (`modules/depth.js`, `tools/depth/`) and Lock (`lock/`)

| ID | Requirement | Accepted when |
|---|---|---|
| D1 | Foreground segmentation | Local, once per picture, cached by content; without the optional model everything still works, just flat |
| D2 | Depth on the desktop | Layers with parallax following the pointer or slow ambient motion; stops when covered by a window, on battery (option), and with animations off |
| D3 | Cinematic motion | Slow camera moves over a still picture. Video only if it can be done without a second desktop hack |
| D4 | Time of day | The picture changes light over the day, or a set of pictures by time; follows the system clock, no polling |
| D5 | Per-workspace wallpaper | Right on the desktop, in cards, in the overview and during the switch; the user's GNOME wallpaper setting is never changed |
| D6 | Lock: clock with depth | The clock sits between background and foreground; readable over every picture (adaptive contrast) |
| D7 | Lock: clock typography | Font, weight, size, format |
| D8 | Lock: media controls | Title and play/pause/next for the running player; the title can be hidden |
| D9 | Lock: continuity | Same picture and position before, during and after locking |
| D10 | Lock: security | See SECURITY.md. The prompt is GNOME's own, pixel for pixel. Any error leaves GNOME's lock screen |

## E · Glass (`modules/glass.js`, `ui/tokens.js`, `ui/theme.js`)

| ID | Requirement | Accepted when |
|---|---|---|
| E1 | GNOME surfaces in the same look | Panel, menus, quick settings, calendar, notifications, dialogs, switchers |
| E2 | Background blur | A shared helper for overlay surfaces; no rectangle behind round corners; measured cost; can be turned off |
| E3 | Adaptive transparency | Panel is clear over the desktop and solid under a maximised window |
| E4 | Accent from the wallpaper | Once per change, off the main loop, legible in both appearances |
| E5 | Light, dark, high contrast | All surfaces |
| E6 | States | Every component in every state on one test sheet, looked at |

## F · Dock (`modules/dock.js`)

| ID | Requirement | Accepted when |
|---|---|---|
| F1 | One dock | Never beside Ubuntu Dock, Dash to Dock or Dash to Panel: if one runs, Spaces Dock waits and says so, and offers to switch it off; that is undone when Spaces Dock is turned off |
| F2 | Icons grow near the pointer | Smooth, no layout pass per frame, no clipping |
| F3 | Launch, running, active | Launch feedback; one mark per window up to three; lume on the active app |
| F4 | Unread badges | From apps that report them (LauncherEntry) |
| F5 | Window previews | Live, on hover, click to switch, close button |
| F6 | Auto-hide | Hides only when a window needs the space; shows at the screen edge with pressure; never steals clicks |
| F7 | Workspace-aware | Option: only this workspace's windows. Click on an app open elsewhere opens a new window here, or brings a one-window app here |
| F8 | Pin, reorder, drag and drop, menu, assign to workspace | Uses GNOME's favourites and app menu |
| F9 | Position and size | Bottom, left, right; keyboard reachable |

## G · Tiling (`modules/tiling.js`)

| ID | Requirement | Accepted when |
|---|---|---|
| G1 | Visual targets | Halves and quarters shown while dragging near edges and corners |
| G2 | Shortcuts and restore | Tile, untile; the size before tiling comes back |
| G3 | Side by side | After tiling one window, pick another for the free space |
| G4 | Shared divider | Resizing one of two neighbours resizes the other |
| G5 | Task groups | Named or implicit group raises and minimises together |
| G6 | Arrangements last | Saved in profiles, restored with them |
| G7 | Focused switching | A switcher for the current workspace or group only |
| G8 | With Tiling Assistant | If it runs, G1–G4 leave everything to it and say so; G5 and G7 still work |

## H · Command (`modules/command.js`)

| ID | Requirement | Accepted when |
|---|---|---|
| H1 | Opens on a shortcut, types at once | Visible and focused within 100 ms; Esc closes; focus returns |
| H2 | Apps, windows, workspaces, profiles, actions | Ranked: exact, prefix, word start, fuzzy; what is used often comes first |
| H3 | Files, settings | Through GNOME's own search providers, asynchronously, never blocking typing |
| H4 | Calculator | Own small parser, no eval |
| H5 | Clipboard history | Opt-in, memory only, rules in SECURITY.md |
| H6 | Own commands, project shortcuts | Set in preferences as argument lists |
| H7 | Confirmation | Anything that ends work or power state asks first |

## I · Control (`modules/control.js`)

| ID | Requirement | Accepted when |
|---|---|---|
| I1 | Quick settings | GNOME's own Wi-Fi, Bluetooth, brightness, volume and device menus stay the engine; Spaces adds what is missing |
| I2 | Focus mode | One switch: Do Not Disturb plus hiding distractions, timed if wanted; restores what was before |
| I3 | Battery | Time left and health where the system reports it |
| I4 | Media | Player controls in quick settings |
| I5 | On-screen displays | Volume and brightness in the shared look, animated, changes in place |
| I6 | Notifications | Grouped by app in the list; actions only where the app offers them; a short history of dismissed ones, memory only, opt-in |
| I7 | Audio devices | Quick switching between outputs and inputs |

## J · Widgets (`modules/widgets.js`)

| ID | Requirement | Accepted when |
|---|---|---|
| J1 | Clock, calendar, battery, media, system resources | Update on events; resources only while visible |
| J2 | Weather | Through GNOME Weather's own data, off by default |
| J3 | Reminders | From GNOME's calendar service |
| J4 | Service status | User-chosen systemd user units and local ports |
| J5 | Edit mode | Drag to a grid, sizes, add and remove; layout lasts and adapts to another resolution |
| J6 | Quiet | Below windows, optional fading while windows are open, no timers when covered or locked |

## K · Profiles (`session.js`, `layout.js`)

| ID | Requirement | Accepted when |
|---|---|---|
| K1 | Several named profiles | Create, rename, delete, duplicate, save over (asks), pick one for login. The v0.1 layout becomes the first profile |
| K2 | Contents | Workspaces, apps, window counts, geometry, state, monitor, tiling, assignments |
| K3 | Switching environments | Restoring profile B with A open: what fits is reused, nothing is closed, windows not in B go to a workspace of their own (option) |
| K4 | Restore | Progress, result per window, cancel, retry what failed |
| K5 | No duplicates | An app that is open is never started again; repeated restores change nothing |
| K6 | Missing apps, other resolution, partial success | Reported, scaled, the rest continues |
| K7 | Import and export | Without titles; imported files are untrusted |
| K8 | Login restore | Opt-in, once per login (exists) |
