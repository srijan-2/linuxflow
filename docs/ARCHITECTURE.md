# Architecture

One GNOME Shell extension with a small core and optional modules, plus a separate, much smaller extension for the lock
screen. Target: GNOME Shell 46.0, Mutter 46.2, GJS 1.80.2, Wayland.

```
src/                          spaces@antimatter-labs   (session mode: user only)
├── extension.js              enable/disable, wires the core together
├── ownership.js restore.js   the only code that changes GNOME's own workspace settings; also the recovery path
├── workspaces.js model.js    workspace identity, names, order
├── session.js                saves and restores profiles; placing.js: windows, screens, workspaces
├── store.js layout.js        profile files (shared with the preferences process), format, validation, matching
├── shelf.js indicator.js report.js
├── modules.js                turns modules on and off, isolates failures, crash guard
├── modules/index.js          registry: name -> class
├── modules/<name>.js         one optional module each (more files in modules/<name>/ when needed)
├── ui/tokens.js theme.js     design tokens, generated stylesheet
├── ui/motion.js              shared timing
├── prefs.js prefs/<name>.js  preferences (separate process, GTK 4 / Adwaita)
└── schemas/*.xml             one schema per module
lock/                         spaces-lock@antimatter-labs (session mode: unlock-dialog only)
tests/harness/                isolated headless Shell, mocks, helpers
```

## Module contract

```js
export class Dock {
    constructor(context) {}  // stores references only, nothing visible, nothing connected
    enable() {}              // may throw; the manager then calls disable() and carries on without it
    disable() {}             // must cope with a half-finished enable(), and leave no trace
    static giveBack(context) {} // only if it changes something outside Spaces that outlives it, see below
}
```

- Register the class in `src/modules/index.js`, its page in `src/prefs/index.js`. Its switch is `module-<name>` in the
  main schema (already there). Its own keys go in `schemas/org.gnome.shell.extensions.spaces.<name>.gschema.xml`,
  path `/org/gnome/shell/extensions/spaces/<name>/`.
- `context`: `extension`, `settings(name)`, `theme`, `workspaces`, `session`, `indicator`, `shelf`, `module(name)`
  (another running module or null; never assume it is there).
- **`disable()` runs on every screen lock.** It must not undo the user's choices, only this module's traces.
- A module that changes a setting of GNOME (another dock off, Do Not Disturb on) writes down what was before, syncs, and
  only then changes it. The code that puts it back uses Gio only, and is called from three places: the module itself,
  `static giveBack(context)` (after a crash or a failed start) and `src/restore.js` (uninstall without a Shell).
- Everything a module connects, it connects with `connectObject(..., this)` or stores, so `disable()` can undo it.
  Timers are stored and removed. Overrides go through `InjectionManager`. Actors are destroyed.
- Never remove or retype a settings key once released. On Wayland the old code runs until logout, and GSettings ends the
  whole Shell when a key is missing. `tests/install.test.sh` holds the list.
- Private Shell API is allowed only where nothing public exists. Check that it is there before patching, fall back to
  stock behaviour if not, and list it in the table below.
- Pure logic (maths, parsing, ranking) goes in files without Shell imports, tested with plain `gjs`.

## Failure handling

| What fails | What happens |
|---|---|
| A module throws while starting | It is stopped and cleaned up, a notification says so, everything else runs |
| The Shell dies within 20 s of starting modules | At the next login those modules are switched off and a notification says so (`starting` key) |
| The Shell keeps crashing | GNOME itself turns all extensions off |
| Everything is broken | `uninstall.sh` works from a text console |

## Lock screen

`disable()` runs when the screen locks, so the main extension has no code running there. What the lock screen shows is
drawn by `spaces-lock@antimatter-labs`, which GNOME runs in `unlock-dialog` mode only. The separation is enforced by
GNOME rather than by our own checks: no launcher, search, clipboard or window preview can be reached from a locked
screen because that code is not enabled. It gets copies of the few files it shares (`package.sh`: `ui/tokens.js`,
`ui/material.js`, `ui/lens.js`, `ui/motion.js`, `modules/depth/backdrop.js` and `paths.js`, `prefs/lock.js`), since the main extension is off then.
Every callback runs through `lock/guard.js`: the first error, anywhere, takes all of ours away and GNOME's lock screen is
left. See [SECURITY.md](SECURITY.md).

## Shared services

- **Theme** (`ui/theme.js`): writes and loads a stylesheet generated from `ui/tokens.js`. Follows light/dark, high
  contrast, accent and opacity. Modules use the `sp-*` classes and listen to `changed` only if they draw by hand.
  - `theme.backdrop(actor, source?)` puts glass (DESIGN.md) behind a surface. Call it once for every floating surface; it does nothing
    while Glass or its blur is off and goes with the actor. The actor's parent must not line its children up: no
    `St.BoxLayout`; an `St.Bin` is fine. It shows windows and wallpaper only, not other Shell surfaces below.
  - `theme.variant({dark: true})` gives the tokens for something that is always dark, like the overview.
  - `theme.accent`, `theme.blur`, `theme.material`: set by Glass only.
- **Session** (`session.js`): `profiles()` (cheap, for menus), `current`, `save(id?, name?)`, `restore(id?)`, `retry()`,
  `stop()`, `running`, `entries`, `watch(changed)`, `rename`, `duplicate`, `remove`, `setLogin`, `exportTo`, `importFrom`.
  `addPart(name, {save(windows), restore(data, windows)})` / `removePart(name)` keep a module's own data in every
  profile; `windows` are in the same order both times, null for one that could not be restored.
- **Workspaces** (`workspaces.js`): `count`, `activeIndex`, `name(i)`, `id(i)`, `workspace(i)`, `create()`, `remove(i)`,
  `move(a, b)`, `rename(ws, name)`. Workspace ids survive renames, reorders and logins; store ids, not positions.

## Private Shell API in use

| File | What | Why nothing public |
|---|---|---|
| `shelf.js` | `ThumbnailsBox` methods, `_thumbnails`, `_porthole`, `_indicator`, `_maxThumbnailScale` | GNOME has no API for the workspace strip |
| `extension.js` | `Shell.App.open_new_window` override | one-window apps |
| `modules/flow/edge.js` `recent.js` | `Main.wm._workspaceAnimation.movingWindow`, `.gestureActive` | the dragged window stays under the pointer; no reordering during a swipe |
| `modules/flow/assign.js` | `WindowMenu.prototype._buildMenu` override | adds one item to the window menu |
| `modules/flow/appOverview.js` | `Shell.WindowPreviewLayout`, `BackgroundManager` | GNOME's own layout maths |
| `modules/flow/search.js` | `Main.overview.searchController.addProvider` | in-process search provider |
| `modules/glass.js` | overrides of `BoxPointer.open`, `SwitcherPopup.show`, `OsdWindowManager.show`; `_switcherList`, `_osdWindows`, `_hbox`, `messageTray._bannerBin` | these surfaces come and go, and each needs its backdrop when it opens |
| `modules/depth.js` | `BackgroundManager.prototype._createBackgroundActor` override; `layoutManager._backgroundGroup`, `WorkspaceGroup.workspace`, `metaWorkspace`, `_thumbnailsBox._thumbnails` with `_viewport` and `_contents`, `dateMenu._clock`, `customJS_ding` | to find every wallpaper GNOME draws and know whose it is; clock changes; desktop icons are not windows |
| `modules/depth/parallax.js` | `Shell.GLSLEffect.get_pipeline().set_layer_texture` | hands the depth map to the shader |
| `modules/motion/{wm,windows,minimise}.js` | `Main.wm` effect sets (`_mapping`, `_minimizing`, …), `_<effect>WindowDone`, `_shouldAnimateActor`, `skipNextEffect`, `__animationInfo`; GNOME's own signal handler is blocked while ours is connected | GNOME binds its handlers when it starts, so overriding the methods changes nothing |
| `modules/motion/workspaces.js` | `WorkspaceAnimationController._prepareWorkspaceSwitch`, `animateSwitch`, `_switchData`, `_workspaceGroups`, the overview's `_stateAdjustment` | depth is added to GNOME's own switch, so gestures stay in step |
| `modules/motion/popups.js` | `BoxPointer.ease`, `_arrowOrigin`, `_arrowSide`, `messageTray._bannerBin` | menus grow from what they belong to |
| `modules/dock.js` `dock/rivals.js` | `extensionManager.lookup()`; writes GNOME's `enabled-extensions` and `disabled-extensions` when the user asks for it | never two docks; exactly that is undone |
| `modules/dock/bar.js` | `layoutManager.addChrome`, `ctrlAltTabManager.addGroup`, `AppMenu`, `AppFavorites`, `DND` | GNOME's own menu, favourites and dragging |
| `modules/dock/badges.js` | owns the bus name `com.canonical.Unity` | apps report badges only while somebody owns it |
| `modules/command/{command,search,sources}.js` | `remoteSearch.loadRemoteSearchProviders`, `systemActions`, `layoutManager.modalDialogGroup`, `animationUtils.ensureActorVisibleInScrollView` | GNOME's own search providers and power actions |
| `modules/command/clipboard.js` | `Meta.Selection` `owner-changed`, `Meta.SelectionSourceMemory` | St.Clipboard has no signal; Mutter offers a secret again, unmarked, when its app quits |
| `modules/control/devices.js` | `quickSettings._volumeOutput`, `._volumeInput`, their `_output`, `_input`, `_deviceItems`; the items' `_ornament`, `_icon`, `label` | there is no public list of sound devices |
| `modules/control/notifications.js` | `dateMenu._messageList`, `_notificationSection._list`, `_addSection`, `_clearButton`; `Message._header`, `_updateExpandButton`; `moveMessage` override | grouping in GNOME's own list |
| `modules/control/media.js` | `MprisPlayer._close()` | nothing else lets go of its proxies |
| `modules/control/osd.js` | own `show` and `hideAll` on `Main.osdWindowManager`, removed with `delete` | Glass overrides the prototype's; both must come and go in any order |
| `modules/widgets.js` | `Main.layoutManager._backgroundGroup`; `BackgroundMenu.prototype.open` | above the wallpaper and below all windows without any stacking of our own; an entry in the desktop's menu |
| `modules/widgets/{reminders,weather}.js` | `DBusEventSource`; the date menu's own `_weatherItem._weatherClient` | GNOME's own calendar and weather, nothing asked twice |
| `modules/widgets.js` | `MonitorGroup._workspaceGroups[]._background`, seen through `Main.uiGroup` | the widgets slide with their workspace; missing: they are away while it slides |
| `modules/tiling.js` | `Main.wm.setCustomKeybindingHandler`, `Meta.keybindings_set_custom_handler` | GNOME's own keys for left, right and restore, with our tiles |
| `modules/tiling/rival.js` | `extensionManager.lookup()` and its state signal; writes the two extension lists when the user asks for it | never two that tile |
| `modules/tiling/switcher.js` | `SwitcherPopup`, `SwitcherList`: `_items`, `_switcherList`, `_select`, `_showImmediately`, `_disableHover` | the grab, the modifier and scrolling are GNOME's |
| `modules/tiling/glide.js` | reads `actor.__animationInfo` | leaves GNOME's and Motion's animations alone |
| `modules/monitors.js` | `wm.handleWorkspaceScroll`, `wm._showWorkspaceSwitcher`, `wm.setCustomKeybindingHandler` | shortcuts and scrolling for the monitor under the pointer |
| `modules/monitors/view.js` | `wm._workspaceAnimation`: own `_prepareWorkspaceSwitch` on the object, `_switchData`, `_swipeTracker`; `wm._switchWorkspaceDone`; `MonitorGroup`; `SecondaryMonitorDisplay` and `Workspace._isMyWindow` in the overview | GNOME slides and swipes all monitors at once. On the object, because Motion overrides the class |
| `lock/{extension,face,picture}.js` | `Main.screenShield._dialog`: `_adjustment`, `_backgroundGroup`, `_clock` (hidden by clipping, `_hint` read), `_stack`, `_notificationsBox`; the dialog's parent's `translation_y`; `Meta.MonitorManager` `power-save-mode-changed` | GNOME has no API for the lock screen. A missing one leaves GNOME's own |
| `ui/theme.js` | style class `osd-monitor-label`; `global.window_group.set_size()` while blur is on | GNOME 46 has no accent colour setting; a clone of an actor without a size is empty |

Do not use `Clutter.DeformEffect` or any other per-vertex callback in JS: it hung the Shell during garbage collection in a
test. A shader does the same job. For the same reason, no JS object for every pixel of a picture: on the lock screen that much garbage
hung the Shell after 11 to 27 locks. The same goes for anything rebuilt many times a second, whatever it is made of: what
other programs can trigger needs a pause between two rebuilds (`_onMedia()` in `lock/face.js`).
