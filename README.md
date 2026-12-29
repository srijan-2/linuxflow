# Spaces

Named workspaces that stay, and a desktop around them that feels like one thing. For GNOME Shell 46 on Wayland
(Ubuntu 24.04). Version 0.2.0.

![Windows over a desktop with a clock and a calendar, the workspace's name in the panel, the dock](docs/images/desktop.jpg)

Everything is tested in an isolated GNOME Shell. What still needs a real screen, touchpad or login is listed in
[docs/checklist.md](docs/checklist.md); what is finished and what is not, in [docs/STATUS.md](docs/STATUS.md).

## Install or update

No root needed. From this folder:

```sh
./install.sh
```

Log out and in, then:

```sh
gnome-extensions enable spaces@antimatter-labs
gnome-extensions enable spaces-lock@antimatter-labs   # optional: the lock screen
```

To remove both and put GNOME's settings back:

```sh
./uninstall.sh
```

## The parts

After an install only the named workspaces and profiles run. Everything else is **off** until you turn it on, one by one,
in **Spaces preferences → Modules** (`gnome-extensions prefs spaces@antimatter-labs`).

| Part | What you get |
|---|---|
| **Spaces** | Named workspaces that stay, as live cards in the overview |
| **Profiles** | Save your windows and workspaces under a name, switch between "Work" and "Home" |
| **Flow** | Drag windows across the screen edge, assign apps to workspaces, an overview of one app, pinned windows |
| **Motion** | One way of moving for windows, workspaces and menus |
| **Glass** | One look for panel, menus and notifications, blur, an accent from your wallpaper |
| **Dock** | Your apps at the edge of the screen. It waits while Ubuntu Dock runs and offers to switch it off |
| **Tiling** | Snap targets, a shared divider, groups. Leaves snapping to Tiling Assistant if that runs |
| **Command** | One box for apps, windows, settings, sums, your own commands: Super+/ |
| **Control** | Focus mode, battery details, media controls, on-screen displays, grouped notifications |
| **Widgets** | A few calm widgets on the desktop |
| **Depth** | Wallpapers with depth; needs a one-time download that you start yourself, see [docs/DEPTH.md](docs/DEPTH.md) |
| **Monitors** | Another workspace on each monitor. Experimental: Mutter has one set of workspaces, this moves windows |
| **Spaces Lock** | A clock and picture for GNOME's own lock screen. The password prompt stays GNOME's |

| | |
|---|---|
| ![Overview with named cards](docs/images/overview.jpg) | ![Command palette](docs/images/command.jpg) |
| ![Two tiled windows](docs/images/tiled.jpg) | ![Lock screen](docs/images/lock.jpg) |

The pictures are from the test Shell, with GNOME's own apps. Wallpaper: "Province of the south
of France" by orbitelambda, from Ubuntu 24.04, [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/);
the pictures that show it are under the same licence.

## Workspaces

| To | Do |
|---|---|
| See all workspaces | Open the overview: each is a named card, the active one has an accent bar |
| Switch | Click a card, use the top-bar menu, or GNOME's own shortcuts and three-finger swipes |
| Move a window | Drag it onto a card |
| Get a one-window app (e.g. Spotify) from another workspace | Click its icon: its window comes to you |
| Reorder | Drag a card by its name |
| Create, rename, delete | Top-bar menu (it shows the current workspace name) |
| Use the cards by keyboard | In the overview press Ctrl+Alt+Tab, pick the cards. Arrows move, Ctrl+arrows reorder, Enter switches, F2 renames, Delete deletes |

Deleting a workspace moves its windows to the one beside it. Nothing is closed.

## Profiles

Save, switch, rename, duplicate, import and export in the top-bar menu and the preferences.

- They do **not** restore documents, browser tabs, terminals or unsaved work.
- Switching never closes a window and never asks a running app for more windows unless you allow it.
- Apps that GNOME cannot identify are saved but cannot be reopened.
- **Restore at login** (off by default) runs once, 10 seconds after you log in, never on unlock.

## What it changes, and your data

- GNOME's dynamic workspaces go off so that empty ones stay, and names go to GNOME's `workspace-names`. Turning Spaces
  off keeps this, because GNOME also turns extensions off at every screen lock. Turn off **Keep empty workspaces**, or run
  `./uninstall.sh`, to get your old settings back. Removing Spaces in GNOME's Extensions app while it is on does that too.
- The Dock switches Ubuntu Dock off, Tiling pauses Tiling Assistant, and Focus turns Do Not Disturb on, only when you ask.
  Tiling also takes over GNOME's edge tiling, and Monitors "workspaces on all displays". All of it goes back to how it was
  when you turn the part off.
- `~/.local/share/spaces/` holds your profiles (with window titles, readable only by you) and a copy of your settings from
  before the first install. Uninstall leaves it; delete it if you do not want it.
- Clipboard history is off by default, stays in memory, and is forgotten at every lock.
- No network access, except the weather widget and the depth download, if you turn them on.

More: [docs/SECURITY.md](docs/SECURITY.md).

## Problems

| Symptom | Try |
|---|---|
| Shell broken after enabling something | If it crashed, Spaces turns the new parts off by itself at the next login. Otherwise Ctrl+Alt+F3, log in, run `./uninstall.sh` here, log in again graphically |
| A part does not start | A notification says so. Details: `journalctl --user -g Spaces` |
| Cards look like plain GNOME thumbnails | A GNOME update may have changed the overview. Same command |
| No snap targets from Spaces | Tiling Assistant is running. The Tiling page lets you choose |

## Develop

```sh
tests/run-all.sh          # everything, in an isolated Shell; does not touch your session
tests/run-all.sh dock     # one part
./package.sh              # builds the two zips in dist/
```

Start with [AGENTS.md](AGENTS.md) and [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Licence

GPL-2.0-or-later. See [LICENSE](LICENSE).
