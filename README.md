# Spaces

Named, persistent workspaces for GNOME Shell 46 on Wayland (Ubuntu 24.04). Version 0.1.0, not yet tried in a daily
session: see [docs/checklist.md](docs/checklist.md).

## Install

No root needed. From this folder:

```sh
./install.sh
```

Log out and in, then:

```sh
gnome-extensions enable spaces@antimatter-labs
```

To remove it and put GNOME's workspace settings back:

```sh
./uninstall.sh
```

## Use

| To | Do |
|---|---|
| See all workspaces | Open the overview: each is a named card, the active one has an accent bar |
| Switch | Click a card, use the top-bar menu, or GNOME's own shortcuts and three-finger swipes |
| Move a window | Drag it onto a card |
| Get a one-window app (e.g. Spotify) from another workspace | Click its icon: its window comes to you |
| Reorder | Drag a card by its name |
| Create, rename, delete | Top-bar menu (it shows the current workspace name) |
| Use the cards by keyboard | In the overview press Ctrl+Alt+Tab, pick the cards. Arrows move, Ctrl+arrows reorder, Enter switches, F2 renames, Delete deletes |
| Set your own shortcuts | `gnome-extensions prefs spaces@antimatter-labs`. None are set to begin with |

Deleting a workspace moves its windows to the one beside it. Nothing is closed. App icons on a card mark minimized
windows.

## Save and restore

**Save layout** (top-bar menu) records your open windows. **Restore layout** reopens missing apps, puts windows back
on their workspaces, then lists what it could not restore.

- It does **not** restore documents, browser tabs, terminals or unsaved work.
- It never closes a window and never asks a running app for more windows.
- Apps that GNOME cannot identify are saved but cannot be reopened.
- **Restore layout at login** (preferences, off by default) does this once, 10 seconds after you log in, never on
  unlock.

## What it changes, and your data

- Turns GNOME's dynamic workspaces off so empty ones stay, and writes names to GNOME's `workspace-names`.
  Disabling keeps this, because GNOME also disables extensions on screen lock. Turn off **Keep empty workspaces**, or
  run `./uninstall.sh`, to get your old settings back. **Do that before removing Spaces any other way.**
- `~/.local/share/spaces/` holds the saved layout (includes window titles, readable only by you) and a copy of your
  settings from before the first install. Uninstall leaves it; delete it if you do not want it.
- No network access.

## Problems

| Symptom | Try |
|---|---|
| Shell broken after enabling | Ctrl+Alt+F3, log in, run `./uninstall.sh` here, log in again graphically |
| Cards look like plain GNOME thumbnails | A GNOME update may have changed the overview. Check `journalctl --user -g Spaces` |
| A tiled window loses its tiling when moved | Known with Ubuntu's Tiling Assistant |

## Develop

```sh
tests/run-all.sh   # runs in an isolated Shell; does not touch your session
```

```sh
./package.sh       # builds dist/spaces@antimatter-labs.shell-extension.zip
```

## Licence

GPL-2.0-or-later. See [LICENSE](LICENSE).
