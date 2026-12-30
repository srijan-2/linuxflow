# Checks that need the real session

All testing so far used an isolated, headless GNOME Shell with stand-in or freshly started apps. The boxes below need a
real screen, touchpad, login or device. You reported on 2026-12-25 that v0.1.0 works after enabling and that new Chrome
windows open per workspace; nothing else here has been tried.

Do the first block first. Turn on **one part at a time**, use it for a while, then the next.

## 1. Install and way back

- [ ] Read "Problems" in the README and know how to reach a text console (Ctrl+Alt+F3)
- [ ] `./install.sh`, log out and in: your v0.1.0 workspaces, names and layout are still there
- [ ] Uninstall once on purpose: Ubuntu Dock, Tiling Assistant and GNOME's workspace settings are as before; install again

## 2. Workspaces and profiles

- [ ] Three fingers left/right switches; up opens the overview with cards; down closes it
- [ ] Drag a window to a card; drag a card by its name; hold the pointer with a window at the screen edge (Flow)
- [ ] Ctrl+Alt+Tab, pick "Workspace cards"; Orca reads names and state
- [ ] Lock and unlock, then log out and in: workspaces, names and order unchanged
- [ ] Save, then restore, with your real apps (Firefox, VS Code, snaps, Android Studio, Spotify, tray apps)
- [ ] Two profiles: save "Work" and "Home", switch between them with apps open; nothing closes, nothing opens twice
- [ ] Turn on restore at login and reboot five times: no app opens twice

## 3. Look and motion

- [ ] Motion: switching by touchpad and keyboard, minimise and restore, opening and closing windows look smooth
- [ ] Glass: panel, menus and notifications are readable over your own wallpapers, in light and dark
- [ ] Optical glass: the rim bends what is behind it, under the pointer it lights up, dragging a window under it is smooth
- [ ] Lock screen: glass digits and player card; unlock works as before
- [ ] Depth: `src/modules/depth/helper/setup.sh`, parallax with the pointer, nothing moves on battery
- [ ] Battery life and fan with Glass and Depth on, compared with off

## 4. Dock, Tiling, Command

- [ ] Dock: switch from Ubuntu Dock and back; hidden dock comes when you push the edge; badges of your chat or mail app
- [ ] Tiling: snap by touchpad drag, drag the divider between two real apps (a browser and a terminal refuse some sizes)
- [ ] Command: Super+/ opens; your own commands run; with clipboard history on, copy from your password manager and check
      that the secret is **not** in the list

## 5. Control and Widgets

- [ ] Sound devices: switch output and input between speakers, headphones and Bluetooth in quick settings
- [ ] Media keys and controls with your real player; volume and brightness displays
- [ ] Focus: on for a few minutes through a lock and a suspend; Do Not Disturb is afterwards as it was before
- [ ] Battery details are right on battery and on mains
- [ ] Widgets: place, move, lock and unlock; weather only after you chose a place in GNOME Weather

## 6. Lock screen (Spaces Lock)

Keep a text console within reach the first time. GNOME's own prompt does the unlocking in every case.

- [ ] Lock and unlock with the password, once wrong and once right, and with the fingerprint if you use one
- [ ] Lock, suspend, resume, unlock; let the screen go dark by itself, wake it, unlock
- [ ] With "Customize Clock on Lock Screen" on, and with it off
- [ ] Unplug or plug a monitor while locked
- [ ] Turn "show notifications on the lock screen" off in GNOME: titles of what is playing are hidden too

## 7. A second monitor

- [ ] Save a profile, unplug, restore: windows come to the laptop screen, and back after replugging
- [ ] Monitors (experimental): each screen switches by itself; unplug the cable while another workspace is showing there
