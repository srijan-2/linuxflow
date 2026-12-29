# Workspaces per monitor: what Mutter 46 allows

Mutter 46.2 has one list of workspaces and one active workspace for the whole display (`meta-workspace-manager.c`).
Independent workspaces do not exist in it, so everything below only makes it look that way. Tried in the headless Shell with
two and three virtual monitors and real GTK clients; statements about Mutter's order of events were read in its source (tag
46.2) and, unless said otherwise, then watched.

## Mechanisms

| Mechanism | Seen | Verdict |
|---|---|---|
| a1. GNOME's "main monitor only", other windows hidden by minimising | Alt+Tab lists them as minimised, the client is told, the user's own minimised windows cannot be told apart, focus jumps to the main monitor | no |
| a2. The same, hiding the window's actor | The window stays focusable (`focus s1` while invisible), and the next switch of the main monitor shows the actor again (`visible true`) | no |
| b. "All displays", workspaces of a monitor shifted round by a number | Works on the same principle as c, but a switch of the main monitor moves every window on the others (12 of 12, against 6.7 on average with c), nothing is where its name says, and adding or deleting a workspace renumbers all | worse than c |
| **c. "All displays", the shown and the active workspace trade places** | Two workspaces differ from what is displayed, the rest is where its name says. Nothing about a window has to be remembered: the same trade leads back | **built** |
| d. Pinning what other monitors show to all workspaces | Nothing moves on a switch, but such windows cannot be told from ones the user pinned, cards show them as pinned, profiles save them as pinned, and the focus goes to them on every switch (`focus s2`) | no |

The rule of c: a window on monitor *m* that belongs to workspace *w* is really on

    active      if w is what m shows
    shown by m  if w is the active one
    w           otherwise

On the main monitor, which shows the active workspace, that changes nothing. Everything visible anywhere is on the active
workspace, so new windows, the dock, "raise", drag and drop and moves to another monitor need no help.

## What a window notices

| Question | Answer (nested) |
|---|---|
| Flicker | None if the move happens before the next frame. `settle()` runs in a `RESIZE` later, after `workspace-switched` and before anything is shown or hidden. Every frame of every switch is compared in the test |
| Focus | Mutter gives the focus to the most recent window of the new workspace, also one on another monitor that is out of sight a moment later. It is put right in the same step |
| That window | Mutter shows it at once and puts off hiding until GNOME's slide ends (250 ms in view on the wrong monitor). Found in the film, so it is hidden by hand |
| Stacking | `change_workspace` leaves it alone |
| Clients | See no change: no unmap, no minimise. Hidden windows are suspended as on any other workspace |
| Dialogs | Mutter moves parents and dialogs together; only parents are moved |
| Always on top, pinned | Unaffected; pinned windows are left out |
| Alt+Tab to a hidden one | GNOME switches the *main* monitor to where the window really is. That is taken back and the right monitor switched, before a frame is drawn |
| GNOME's slide | Moves all monitors. The other ones are left out, and a monitor on its own gets GNOME's own slide with its own workspaces |
| Overview | Other monitors show the windows of their current workspace, without a strip (GNOME's would have the real order) |
| Order in the Alt+Tab list limited to one workspace | Windows that were moved count as recent there. The usual list goes by time of use and is right |

## Traps

- Moving windows from inside `active-workspace-changed` is dangerous. If the window that is being activated moves away,
  `activate_with_focus` and `activate` call each other without end; if a workspace is being deleted, a window put back on it
  trips an assertion. Both end the Shell. (Read in the source, not tried.)
- `WorkspaceGroup._syncStacking` throws when a window joins during a slide ("record is undefined"), stock GNOME too.
- `InjectionManager` puts back what it found. When two modules override the same method of a class and the first one stops, the
  second one's override goes too, and a dead one can come back later. Motion and this module both need `_prepareWorkspaceSwitch`:
  switching Motion off made both monitors slide and logged errors. This one now hooks GNOME's one controller object instead.
- GNOME 46 keeps the overview's view of a monitor that is unplugged while the overview is open and logs errors, with or without
  this module.

## Plugging

`org.gnome.Mutter.DisplayConfig.ApplyMonitorsConfig` takes a virtual monitor out of the layout and puts it back in the headless
Shell. Mutter then does all it does for a cable: windows move to the main monitor and return, about one pixel off. What it does not
do is told above: it knows nothing of the workspace a monitor showed. A real cable was not tested.

## What saved layouts and Flow read

They read the real workspace. For a window on another monitor that is wrong exactly if it belongs to the shown or the active
workspace. `homeOf(window)`, `realOn(monitor, workspace)`, `shownOn(monitor)` and `switchTo(monitor, workspace, window)` are there
for them.

Profiles, Flow's edge drag and its app assignments use them, through `session.homeOf(workspace, window)` and
`session.placeFor(workspace, monitor)`. Flow's fullscreen workspaces leave other monitors alone. A group of tiles stays one
when all its windows change workspace in the same step. Tested in `tests/modules/monitors-others.js`.

## Undoing it

| When | What happens |
|---|---|
| Turned off | Every window goes to the workspace it seemed to be on, then GNOME's option gets the value it had, including "never set" |
| Screen lock | Windows stay. Which monitor shows what is kept in `state` (window ids and positions, no titles) and used again only by the same Shell process |
| Shell crash or logout | Windows are ordinary windows on ordinary workspaces at any moment. The old value of the option is in `snapshot`, written before the option is changed |
| Crash or failed start of the module | The module manager calls `Monitors.giveBack(context)` |
| Uninstall without a Shell | `giveBack()` in `src/modules/monitors/setting.js` needs only Gio; `src/restore.js` calls it, tested in `tests/install.test.sh` |

If the option is `true` again when it is undone, the user turned it on meanwhile, and it is left alone.

## Kind of evidence

| What | Level |
|---|---|
| Switching, moving, dragging, focus, stacking, dialogs, two and three monitors, lock (`session-mode` as the harness does it) | Nested |
| Unplugging and plugging in, also of the main monitor and while locked | Nested, through Mutter's display configuration. No real cable |
| Touchpad swipes | Simulated: the swipe tracker's signals are sent by hand |
| Adding and removing workspaces at random, with 300 random courses | Offline, the rule only. GNOME's dynamic workspaces were not tried in the Shell |
| Smoothness on a real display | Not tested |

`meta_window_set_stack_position_no_sync: assertion 'window->stack_position >= 0' failed` in a log is Mutter's own, now and then
when a window opens. It is there in runs without this module as well.
