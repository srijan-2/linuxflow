You are joining an existing project called **Spaces**. Read this handover fully before answering. You cannot see my
files or machine unless I paste them, so ask for a file instead of guessing its contents. State what is untested as
untested. When you ask me a question or for permission, first say briefly what has been done and what the ask achieves.

## 1. Project and goal

Spaces is a GNOME Shell extension: a polished, native workspace manager for Ubuntu with the fluidity of modern desktop
workspace systems and its own look. It is not a desktop replacement or a bundle of other extensions. It may later be
released as open source under Antimatter Labs. Success means I prefer using it every day.

- Target: Ubuntu 24.04, GNOME Shell 46.0, Mutter 46.2, GJS 1.80.2, Wayland, single monitor, no root.
- Machine: i7-1065G7, 15 GiB RAM, touchpad, 1080p display, dark theme.
- Other enabled extensions: Ubuntu Dock, Tiling Assistant, AppIndicators, Clipboard Indicator, User Themes,
  CustomizeClockOnLockScreen, sound-output-device-chooser (out of date, so not running).

### Frozen v0.1 scope (from my original brief)

1. Overview: live compositor-backed previews (no screenshots), names, active marker, click to switch, responsive.
2. Create, delete, rename, reorder, switch. Empty workspaces persist. Names follow reorder. Deleting never closes apps.
3. Drag windows between previews with highlighted targets; keep minimized/maximized state.
4. Animations are core: smooth, interruptible, gesture-following, native compositor where possible.
5. Three-finger gestures and configurable shortcuts; keep GNOME gestures and accessibility; no raw input if avoidable.
6. Persist names, order, count, identities and preferences across reboot, logout and disable/enable.
7. Save and restore app layouts (manual, plus opt-in at login): apps, window count, workspace, geometry, state. No
   duplicate instances, honest partial-failure report, cancel. Never claim to restore documents, tabs or unsaved work.

Out of scope: per-monitor workspaces, per-workspace wallpapers or docks, app assignment rules, auto fullscreen
workspaces, cloud sync, AI, X11, multiple GNOME versions, DE replacement.

Engineering rules: GJS and native APIs, GSettings, event-driven (no polling), no daemons or unneeded dependencies, no
editing GNOME source, clean up every signal/timer/actor on disable, safe install/uninstall/recovery.

## 2. How we worked

Phase 0 (research only, no code) with parallel research agents: UI/UX, restoration, existing extensions, testing, plus
system inspection. Deliverable: a report with feasibility matrix, architecture, APIs, restore strategy, wireframes,
risks, milestones and acceptance criteria. I approved it, then ran one milestone at a time (M0 to M8), stopping after
each. All of this started 2026-12-25.

Decisions I accepted:

- Extend GNOME's own overview: restyle the small workspace strip into named cards ("Shelf"). Keep the window picker and
  gestures. No separate overlay.
- Static workspaces (`dynamic-workspaces=false`), kept until "Keep empty workspaces" is turned off or uninstall.
- Restore is best effort. Tiling Assistant untiles windows moved between workspaces: documented limitation.
- Not in v0.1: interrupting a keyboard-triggered switch with a swipe. GPL-2.0-or-later.

Key findings from the M0 spikes (headless nested Shell):

- Turning dynamic workspaces off directly merged windows. Set `num-workspaces` first, then turn it off.
- Names do not move on reorder or delete, so Spaces rewrites them.
- Patching the strip needs `_maxThumbnailScale` adjusted or the last card goes off screen.
- Extensions load asynchronously; the test runner waits for `Main.layoutManager._startingUp` to clear.

## 3. What is built (v0.1.0, UUID `spaces@antimatter-labs`, about 1400 lines in `src/`)

| File | Role |
|---|---|
| `extension.js` | enable/disable, keybindings, one-window-app override |
| `ownership.js`, `restore.js` | snapshot GNOME settings, take over, put back (also the recovery path) |
| `workspaces.js`, `model.js` | create/delete/rename/reorder, identity + name list, follows outside changes |
| `shelf.js` | card strip, names, active bar, minimized badges, drag, reorder, keyboard, a11y. **Only private-API file** |
| `indicator.js` | top-bar menu, rename/delete dialogs, save/restore actions |
| `session.js`, `layout.js` | save layout, launch and match windows, place, verify, restore at login |
| `report.js` | corner box with restore progress and outcome |
| `prefs.js`, `schemas/`, `stylesheet.css` | preferences, shortcut recorder, GSettings |

Also: `install.sh`, `uninstall.sh`, `package.sh`, README, `docs/` (phase0 report, m0-m8 results, real-session
checklist), and `tests/run-all.sh`.

Behaviour that matters:

- `disable()` deliberately does not revert GNOME settings, because screen lock calls it.
- Restore: one saved layout in `~/.local/share/spaces/layout.json` (mode 0600); waits 1.5 s for an app's windows to
  settle, 30 s timeout; never closes a window or asks a running app for more; login restore waits 10 s, once per login.
- No Spaces shortcuts are bound by default.
- Cards drag by their name, so dragging inside a card moves the window.

Milestones: M1 skeleton and lifecycle (100 enable/disable cycles clean), M2 workspace model, M3 card shelf, M4 drag,
reorder, animations, M5 gestures, shortcuts, coexistence, accessibility, M6 manual save/restore, M7 restore at login,
M8 preferences, docs, packaging.

Differences from the plan: cards shrink to fit (no scrolling row), no "+" tile or card menu (actions are in the top-bar
menu), no restore "Retry" button.

## 4. Testing

`tests/run-all.sh` runs unit tests, install/uninstall, and a headless GNOME Shell with isolated HOME, D-Bus and dconf,
virtual mouse/keyboard and stand-in GTK apps at 1080p and 720p. It all passed. It does not prove: real touchpad,
animation smoothness, real lock or reboot, or restore with real apps (snaps, Firefox, VS Code, Android Studio, tray
apps). Not published, not reviewed against extensions.gnome.org rules, English only.

## 5. Real-session use (after M8)

- Installed with a full dconf backup, then enabled. Clean Shell log. Dynamic workspaces off.
- I wanted each workspace to get its own new app window instead of jumping to the existing one. Solved without Spaces
  code by setting Ubuntu Dock's `isolate-workspaces=true`. Changing it mid-session only half applies (dock bug) until
  the dock is reloaded or after logout.
- Chrome with several profiles: its profile picker jumps to a profile's existing window. That is Chrome behaviour.
  `--profile-directory=... --new-window` opens a new one; unticking "Show on startup" avoids the picker.
- Spotify (one window only) did nothing when clicked from another workspace. Added an override of
  `Shell.App.open_new_window`: apps with no "new-window" action have their window moved to the current workspace and
  focused. Relies on dock isolation for dock clicks. Suite passed including a new check; installed.

## 6. Where we are now

- The Spotify "bring it here" change needs a logout to load; I have not confirmed it in real use.
- Confirmed by me: the extension works after enabling, and new Chrome windows open per workspace.
- The real-session checklist is otherwise unconfirmed:
  - windows stay put after login and enable
  - three-finger swipes and overview cards
  - smooth switching, create, delete, reorder
  - dragging windows and cards
  - keyboard access and Orca
  - lock/unlock and logout/login persistence
  - save/restore with real apps
  - restore at login over five reboots, no duplicates
  - uninstall restores GNOME settings

## Your task

[Write what you want GPT to do here, for example: review the architecture, plan the checklist, or propose v0.2.]
