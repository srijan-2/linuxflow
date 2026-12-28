# Real-session checklist

Nothing below has been tried: all testing so far used an isolated, headless GNOME Shell with stand-in apps.
Rehearse recovery first (README, "Problems").

- [ ] Install, log out and in, enable: windows stay on their workspaces
- [ ] Three fingers left/right switches; up opens the overview with cards; down closes it
- [ ] Motion looks smooth: switching, create, delete, reorder
- [ ] Drag a window to a card; drag a card by its name
- [ ] Ctrl+Alt+Tab, pick "Workspace cards"; Orca reads names and state
- [ ] Lock and unlock: workspaces and names unchanged
- [ ] Log out and in: names and order unchanged
- [ ] Save, then restore, with your real apps (Firefox, VS Code, snaps, Android Studio, tray apps)
- [ ] Two profiles: save "Work" and "Home", switch between them with apps open; nothing closes, nothing opens twice
- [ ] Plug in an external monitor, save, unplug, restore: windows come to the laptop screen, and back after replugging
- [ ] Turn on restore at login and reboot five times: no app opens twice
- [ ] Uninstall: GNOME workspace settings are as before
