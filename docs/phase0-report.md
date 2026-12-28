# Spaces: Phase 0 research report (2026-12-25)

## Bottom line

- **Buildable, as an extension of GNOME's own overview.** Keep the window picker and gestures. Replace the look and behaviour of the small workspace strip with a row of named cards.
- **GNOME already does much of v0.1:** switching, three-finger gestures, live previews, dragging windows between thumbnails, and switching shortcuts.
- **Spaces adds:** names, create/delete/rename/reorder, a larger card strip, and best-effort layout restore.
- **Three requirements need softening:** exact restoration, interruptible keyboard switching, and preserving tiled state while Tiling Assistant is enabled.
- **One GNOME setting must change:** `dynamic-workspaces` true → false, or empty workspaces disappear.

Evidence labels: **[V]** checked on this machine; **[S]** read in installed or upstream source or docs by a research agent; **[U]** unverified. Nothing was run inside a live or nested Shell.

---

## 1. System inspection [V]

| Item | Found |
|---|---|
| OS / kernel | Ubuntu 24.04.5 LTS, 6.8.0-155 |
| Session | Wayland, `ubuntu:GNOME` |
| Shell / Mutter / GJS | 46.0 (`46.0-0ubuntu6~24.04.18`) / 46.2 / 1.80.2 |
| Display | One external Acer HA270, HDMI-1, 1920×1080 at 75 Hz, scale 1.0 |
| Hardware | i7-1065G7 (8 threads), Iris Plus + GeForce MX330, 15 GiB RAM (2.9 GiB available at inspection) |
| Touchpad | ELAN `04F3:3140` |
| Appearance | Dark, animations on, text scale 1.0 |
| Workspaces | `dynamic-workspaces=true`, `num-workspaces=4`, `workspace-names=[]`, `workspaces-only-on-primary=true` |
| Tooling | `gresource`, `glib-compile-schemas`, `dbus-run-session` present |

**Extensions**

| Enabled | Note |
|---|---|
| ubuntu-dock | Scroll on dock switches workspaces; patches a thumbnail method (app spread) |
| tiling-assistant | **Untiles windows when they change workspace** |
| clipboard-indicator, user-theme | No overlap found |
| CustomizeClockOnLockScreen | Lock screen only |
| sound-output-device-chooser | Reported OUT OF DATE, so not running |

Disabled: blur-my-shell, just-perfection, dash-to-panel, ding, appindicator, BingWallpaper. The first four patch overview or workspace internals, so enabling them later is a conflict risk.

**Apps and startup:** many snaps (Firefox, Spotify, Telegram, Thunderbird, Postman, Android Studio, Todoist), two flatpaks (Hidamari, Network Displays), autostart of `aw-qt`, Hidamari and komorebi.

**Housekeeping:** loose files of an old extension (`extension.js`, `.git`, …) sit directly in `~/.local/share/gnome-shell/extensions/`. I left them alone.

---

## 2. Feasibility matrix

Classes: **Native**, **Extension** (customization), **Private** (needs private Shell APIs), **Workaround**, **Best effort**, **Not feasible**.

| Feature | Class | Note |
|---|---|---|
| Live previews, compositor clones | Native | `WorkspaceThumbnail` uses `Clutter.Clone` [S] |
| Larger cards, visible names, active marker | Private | Native thumbnails are 5% scale with no names |
| Previews update with window changes | Native | Clones are live |
| Minimized windows in previews | Private | Native thumbnails omit them [V]; show an icon badge |
| Click to switch | Native | |
| Create / delete | Extension (API), Private (buttons) | `append_new_workspace`, `remove_workspace` [V] |
| Delete without closing apps | Native | Mutter moves windows to a neighbour [S]; Spaces shows where first |
| Rename | Extension (storage), Private (inline field) | Names are index-based |
| Reorder | Extension (API), Private (drag UI) | `reorder_workspace` [V]; thumbnails are not draggable [S] |
| Persistent empty workspaces | Workaround | Requires static workspaces |
| Stable identity, same session | Extension | Key by `Meta.Workspace` object [U] |
| Stable identity across restart | Workaround | GNOME has no workspace ID; mapping is by position |
| Drag windows between cards | Native | Highlight styling is Private |
| Preserve minimized/maximized on move | Native | [S]; needs live test |
| Preserve tiled state on move | **Not feasible** with Tiling Assistant | It untiles [V]; its state is private to it |
| Workspace switch and overview animations | Native | |
| Create/delete/reorder animations | Extension | `actor.ease()` on the cards |
| Interrupt a swipe with a swipe | Native | [S] |
| Interrupt a keyboard switch by swiping | Private | Swipe is disabled until it finishes [V]. **Not in v0.1** |
| Three-finger horizontal / up / down | Native | No code needed. Finger count is fixed at 3 |
| Switch and move-window shortcuts | Native | Already bound |
| Configurable shortcuts for Spaces actions | Extension | `Main.wm.addKeybinding` + GSettings |
| Persist names, order, count, preferences | Extension | GSettings |
| Manual save / restore | Best effort | Section 7 |
| Auto restore at login | Best effort | Once per login, off by default |
| Position and size | Best effort | Apps may refuse size [U] |
| Half/quarter tiles | Best effort | Geometry only, not tile state |
| Documents, tabs, terminal contents | Not feasible | Only the app can restore them |

---

## 3. Existing solutions and gap

| Project | 46 | Does well | Lacks | Take from it |
|---|---|---|---|---|
| [V-Shell](https://github.com/G-dH/vertical-workspaces) | Yes | Deep overview changes | Rename, persistence, restore (inferred) | Caution: needs workarounds for Ubuntu Dock |
| [Space Bar](https://github.com/christopher-l/space-bar) | Yes (older releases) | Add, remove, rename, reorder | Overview previews, restore; maintenance mode | Name remapping on reorder |
| [Auto Move Windows](https://github.com/GNOME/gnome-shell-extensions) | Yes | App → workspace rules | Geometry, launching | New-window detection |
| [Workspace Indicator](https://github.com/GNOME/gnome-shell-extensions) | Yes | Thumbnails with window drag | Create, delete, reorder | Small DnD reference |
| [Smart Workspace Manager](https://github.com/devops-dude-dinodam/smart-workspace-manager) | Untested | Multi-monitor sync | Not relevant to v0.1 | Nothing |
| [Another Window Session Manager](https://github.com/nlpsuge/gnome-shell-extension-another-window-session-manager) | [Listed 47–51](https://extensions.gnome.org/extension/4709/another-window-session-manager/) | Save/restore with geometry | Overview; duplicate launches reported | Failure cases to avoid |
| [Smart Auto Move](https://github.com/khimaros/smart-auto-move) | Older releases | Title-aware window matching | Launching | Matching approach |

**The case against building:** native overview + Space Bar + a restore extension covers most of v0.1 with no new code. Check which restore-extension release supports 46 before trying it.

**The case for:** none of those gives one coherent overview with names, management, reorder and restore. That is the justification, and it is mainly about polish. A week with the existing stack would tell you what actually annoys you.

GPL applies to anything copied or derived; ideas are free to reuse. Nothing here is proposed for copying.

**Name:** no extension called exactly "Spaces" was found, but it is close to "Space Bar" and is macOS's term for virtual desktops. Trademarks were not searched.

---

## 4. Architecture

```
                 GNOME Shell process (GJS)
 ┌───────────────────────────────────────────────────────────┐
 │ extension.js   enable / disable, owns everything below    │
 │                                                           │
 │  shellPatch.js ──► Overview › ControlsManager             │
 │  (ONLY private     › ThumbnailsBox                        │
 │   API file)              │                                │
 │       │                  ▼                                │
 │       └──────────► shelf/ (cards, rename, drag, menu)     │
 │                          │ intents                        │
 │                          ▼                                │
 │  model.js (pure) ◄── workspaces.js ──► Meta.WorkspaceMgr  │
 │       │                                                   │
 │  store.js ──► GSettings (names, ids, prefs)               │
 │                                                           │
 │  restore/ capture · matcher.js (pure) · controller        │
 │       └──► Shell.AppSystem, Meta.Window, layouts.json     │
 └───────────────────────────────────────────────────────────┘
  prefs.js (separate process, libadwaita) ──► GSettings
```

Event flow, no polling:

```
user action ─► shelf ─► workspaces.js ─► Mutter
                                           │ signal
             shelf redraw ◄─ model ◄───────┘
```

**Decisions**

1. **Extend the native overview.** A separate overlay would rebuild clones, drag and drop, grabs and gestures, and compete for the vertical swipe.
2. **All private access in one file**, each patch guarded by an existence check, undone with `InjectionManager.clear()`. If a check fails, the native strip stays.
3. **Source of truth** is Spaces' `[(uuid, name)]` list, mirrored to `workspace-names` so other tools agree. After a restart the Nth entry is the Nth workspace. If another tool changed the count, match by name, then position.
4. **Static workspaces.** First enable: snapshot settings, set `num-workspaces` to the current count, **then** turn dynamic off. The other order can merge windows into the last workspace [S].
5. **Do not revert that setting in `disable()`.** GNOME calls `disable()` on screen lock and when some other extension is disabled; reverting would delete empty workspaces. Revert through a "Restore GNOME settings" button and the uninstall script, only if the value is still the one Spaces set.
6. **No daemon, no dependencies, no root.**

---

## 5. APIs required

| Area | APIs |
|---|---|
| Workspaces | `global.workspace_manager`: `append_new_workspace`, `remove_workspace`, `reorder_workspace`, `get_workspace_by_index`; signals `workspace-added/removed`, `workspaces-reordered`, `active-workspace-changed` |
| Names | `Meta.prefs_change_workspace_name`, `org.gnome.desktop.wm.preferences workspace-names` |
| Windows | `global.display.list_all_windows`, `window-created`; `Meta.Window`: `change_workspace_by_index`, `move_resize_frame`, `maximize`, `unmaximize`, `make_fullscreen`, `minimize`, `get_wm_class`, `get_sandboxed_app_id`, `get_gtk_application_id` |
| Apps | `Shell.AppSystem.lookup_app`, `Shell.WindowTracker.get_window_app`, `Shell.App.launch`, `open_new_window`, `can_open_new_window` |
| UI and motion | `St`, `Clutter`, `actor.ease()`, `dnd.js`, `ModalDialog` |
| Config | `Gio.Settings`, `Gio.File.replace_contents` |
| Lifecycle | `Extension`, `InjectionManager`, `Main.wm.addKeybinding`, `global.set_runtime_state` [U] |

## 6. Public versus private

| Dependency | Status | Risk |
|---|---|---|
| Meta, Clutter, St, Gio, Shell typelibs | Public for extensions | Low within 46 |
| `Extension`, `InjectionManager` | Supported extension API | Low |
| `Main.overview._overview.controls._thumbnailsBox` | **Private** | Ubuntu updates could change it |
| `ThumbnailsBox` / `WorkspaceThumbnail` methods, `_thumbnails`, `_maxThumbnailScale` | **Private** | Same; high at GNOME 47+ |
| `dnd.js` delegate protocol | Internal convention | Low to medium |

Only the card strip depends on private code. Workspace management, shortcuts and restore would survive if it broke.

---

## 7. Restoration strategy

**Promise to make:** "Reopens your apps and puts matching windows back on their workspaces. Tells you what it could not restore."

| Reliable | Best effort | Never |
|---|---|---|
| Capture app, workspace, rectangle, window state | Launching, matching, size, position | Documents, tabs, unsaved work, terminal processes |
| Move an existing window | Several windows of one app | Exact reboot equivalence |

"Exact" in the UI means only: the window was verified at the saved workspace, rectangle and state. Everything else is reported as partial or failed.

```
Restore ─► read layouts.json ─► adopt windows already open
        ─► for each missing app: installed? ─no─► report
                                 │yes
                          launch once ─► wait (30 s) for windows
        ─► match ─► place: workspace → unmaximize → geometry
                           → maximize/fullscreen → minimize
        ─► verify, retry once ─► report
```

- **Identify** by desktop ID from `WindowTracker`, with app ID and WM class as fallbacks. Session window IDs do not survive logout.
- **Match** one-to-one by score: title, class instance, workspace, geometry.
- **Duplicates:** one launch per app. No extra window requests for single-instance or self-restoring apps (Firefox, VS Code, JetBrains).
- **Login:** run only if a runtime marker for this session is absent, so unlock and re-enable never restore again.
- **Resolution:** store rectangles as fractions of the work area and clamp.
- **Cancel:** stops further launching and moving. Launched apps stay open. No window is ever closed.
- **Saving:** manual only. Autosave at logout can overwrite a good layout as windows close.
- **File:** `~/.local/share/spaces/layouts.json`, mode 0600 (titles can be sensitive), versioned, written atomically. Unreadable files are kept as `.bak`. No command lines are stored.

```json
{"version":1,"layouts":[{"name":"work","savedAt":"…",
 "monitor":{"w":1920,"h":1080},
 "workspaces":[{"id":"uuid","name":"Code"}],
 "windows":[{"appId":"firefox_firefox.desktop","wmClass":"…","title":"…",
   "workspaceId":"uuid","rect":{"x":0,"y":0,"w":0.5,"h":1},
   "maximized":0,"fullscreen":false,"minimized":false}]}]}
```

**Open unknown:** some snaps' declared window class may not match what they report on Wayland. A spike must confirm this before restore milestones are fixed.

---

## 8. UI direction: "Shelf"

Tabbed index cards on a rail, names underneath, accent bar on the active one.

Idle:
```
                 [ Type to search ]
  ┌────────┐  ┌────────┐  ┌────────┐  ┌──┐
  │ ▢▢     │  │  ▢▢▢   │  │        │  │+ │
  │     ▢  │  │      ◉ │  │ empty  │  │  │
  └────────┘  └────────┘  └────────┘  └──┘
   1 Code      2 Web ⋯     3 Music          ◉ = minimized badge
   ▀▀▀▀▀▀
          [ GNOME window picker, unchanged ]
```
Dragging a window:
```
  ┌────────┐  ╔════════╗  ┌────────┐
  │ Code   │  ║  ghost ║  │ Music  │
  └────────┘  ╚════════╝  └────────┘
   source      Move to "Web"
```
Rename, then delete an occupied workspace:
```
  └────────┘
   2 [Web research|]        Enter saves · Esc cancels

 ┌ Delete "Web"? ─────────────────────────┐
 │ 3 windows will move to "Code".         │
 │ No applications will be closed.        │
 │            [Cancel]  [Move and delete] │
 └────────────────────────────────────────┘
```
Restore progress and partial failure (non-modal, never takes focus):
```
 ┌ Restoring 4 of 6 ────────── [Stop] ┐   ┌ Restored 4 of 6 ──────────────── ┐
 │ ✓ Terminal → Code                  │   │ ! Slack: no window      [Retry]  │
 │ … Firefox → Web  waiting           │   │ ! Editor: position not restored  │
 └────────────────────────────────────┘   └──────────────────────── [Dismiss]┘
```

The delete dialog names the neighbour Mutter will actually use. Choosing another target can come later.

| Layout | Rule |
|---|---|
| 1–7 workspaces at 1080p | Cards about 224×126 |
| 8–10 | Shrink to about 155×87 |
| 1366×768, 1280×720 | Cards up to 190 px, scroll from 8 |
| Spacing | 4 / 8 / 12 / 16 / 24 / 48; card gap 16; radius 10 |
| Type and colour | System font in em; system accent; state never shown by colour alone |

| Motion | ms | Behaviour |
|---|---|---|
| Overview, switch | 250 | Native |
| Hover, drop highlight | 100 | Retargets |
| Drop, create, delete, reorder | 200 ease-out-quad | Retargets; honours `enable-animations` |

**Keys in the shelf:** arrows move focus, Enter switches, F2 renames, Delete deletes, Ctrl+arrows reorder, Shift+F10 opens the menu, Esc cancels. No new global shortcuts by default. These layout numbers are proposals, not tested.

---

## 9. Major risks

| Risk | Effect | Mitigation |
|---|---|---|
| Private strip code changes in an Ubuntu update | Cards break | One patch file, existence checks, native fallback |
| Static switch in the wrong order | Windows merged together | Order in 4.4; test in nested Shell first |
| Setting reverted on lock | Empty workspaces lost | Never revert in `disable()` |
| Tiling Assistant | Moved tiled windows untile | Document; test drag, delete, reorder |
| Ubuntu Dock layout and patches | Overview glitches | Test matrix per milestone |
| Index-based names | Names drift | Permute on every reorder and delete; unit tests |
| Restore matching | Windows swapped or missed | Honest report; never touch a window twice |
| Leaks across lock cycles | Shell instability | 100× enable/disable gate |
| Extension crash on Wayland | Session disruption | Develop in nested Shell; TTY recovery rehearsed |

**Testing**

| Layer | Covers |
|---|---|
| Unit (`gjs`, no Shell imports) | Model, name permutation, matching, corrupt config |
| Nested Shell with isolated `HOME`/XDG dirs | Lifecycle, movement, persistence, animation interruption, 100× cycles. A private D-Bus alone does **not** isolate settings |
| Your real session | Touchpad, keyboard grabs, smoothness, lock, reboot, installed extensions |

**Recovery:** Ctrl+Alt+F3, move the extension folder out of `~/.local/share/gnome-shell/extensions/`, log in again. Rehearse before the first real install. Before install, `dconf dump /` to a backup file.

---

## 10. Milestones

Each ends with unit tests, nested-Shell tests and a manual check by you.

| # | Delivers | Gate |
|---|---|---|
| M0 | Spikes: isolated nested Shell, patching the strip, static switch, snap window IDs | Go/no-go on the architecture |
| M1 | Skeleton, lifecycle, settings snapshot, install/uninstall/recovery | 100× cycles clean |
| M2 | Workspace model, create/delete/rename/reorder by menu and keys, persistence | Survives relogin |
| M3 | Shelf: cards, names, active marker, minimized badges | Visual sign-off |
| M4 | Window drag feedback, card drag reorder, animations | Motion sign-off |
| M5 | Gesture, shortcut and extension coexistence verification, accessibility | Checklist passes |
| M6 | Manual save and restore | Honest reports on your apps |
| M7 | Opt-in auto restore | 5 reboots, no duplicates |
| M8 | Preferences polish, docs, license, packaging | Daily use for a week |

---

## 11. Acceptance criteria

| ID | Feature | Passes when |
|---|---|---|
| O1 | Previews | Every workspace has a live card; a window opening or closing shows without reopening; no screenshots |
| O2 | Names and active marker | Each card shows its name; exactly one is marked active; long names ellipsize |
| O3 | Click to switch | One click lands on that workspace |
| O4 | Responsive layout | 1–10 workspaces usable at 1080p and 720p with nothing clipped |
| W1 | Create | New empty workspace appears, stays, survives relogin |
| W2 | Delete | All windows survive and appear where the dialog said; last workspace cannot be deleted |
| W3 | Rename | Saves on Enter, cancels on Esc, survives relogin |
| W4 | Reorder | Windows and name move together, by drag and keyboard |
| W5 | Persistence of empties | Still present after lock, disable/enable and reboot |
| D1 | Window drag | Target highlights; invalid drop or Esc leaves the window where it was |
| D2 | State on move | Maximized, minimized, fullscreen preserved (tiled excluded) |
| A1 | Transitions | Native switch and overview; create/delete/reorder animate; a second action mid-animation ends in a correct state |
| A2 | Accessibility | With animations off everything still completes; all actions reachable by keyboard |
| G1 | Gestures | One swipe = one switch; up opens; down closes; no new raw input handling |
| K1 | Shortcuts | Native bindings unchanged; Spaces bindings configurable and conflict-free |
| P1 | Config | Names, order, count, preferences survive restart; corrupt data gives defaults, a log line and a backup |
| R1 | Save | Records every normal window with app, workspace, geometry, state |
| R2 | Restore | No second instance of a running app; missing apps reported; other entries continue |
| R3 | Auto restore | Off by default; once per login; never on unlock or re-enable |
| R4 | Cancel and report | Stop halts within 1 s; each entry is shown as exact, partial or failed |
| L1 | Safety | Disable removes all signals, timers, actors and patches; uninstall restores snapshotted settings; no root |

---

## 12. Decisions for you

| # | Question | My recommendation |
|---|---|---|
| 1 | Trial the existing stack first, or build now? | Build, if polish is the goal; otherwise trial for a week |
| 2 | May Spaces switch to static workspaces and keep that until you press "Restore GNOME settings"? | Yes |
| 3 | Approve the Shelf direction (restyle the native strip)? | Yes |
| 4 | Accept best-effort restore with the wording in section 7? | Yes |
| 5 | Accept that Tiling Assistant untiles moved windows in v0.1? | Yes, document it |
| 6 | Keep the name "Spaces"? | Decide before public release |
| 7 | License | GPL-2.0-or-later, as GNOME Shell uses |
| 8 | Allow M0 to create project files and run a nested Shell? | Yes |

**Not checked:** no runtime testing, so animation, clone, gesture and restore behaviour come from reading code. Mutter's window-moving behaviour on delete and static switching comes from an agent's summary of upstream source. Extension compatibility was judged from source only.
