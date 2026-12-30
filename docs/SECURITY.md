# Security

## What is protected

The locked session, the user's open work, the user's GNOME settings, and private data that passes through the desktop
(window titles, clipboard, notifications, file names).

## Threats and rules

| Threat | Rule |
|---|---|
| Something on the lock screen reveals or controls the session | The main extension runs in session mode `user` only. Only `spaces-lock` runs while locked, and it has no window previews, search, launcher, clipboard, commands or notification contents |
| Weakened authentication | `spaces-lock` never touches the authentication prompt, never draws anything that looks like one, never handles its key events, and leaves GNOME's blur and prompt in place when the prompt is shown |
| The lock screen fails to appear because of our code | Every callback in `spaces-lock` goes through `guard.js`; on an error it removes itself and GNOME's own lock screen remains. A hang is no error and cannot be caught, so whatever other programs can trigger is limited: two updates a second from media players, 16 players, 20 restarts in one lock, pictures by size. Not in the guard: the painting of the blurred pictures shared with Depth, where an error leaves GNOME's own clock; nor a shader that the driver refuses to compile (the glass of digits and card, key `glass`, switches it off) |
| Someone in the room reads what is playing | The media card shows title and artist of what is playing or paused by default, as phones do. It has a switch of its own, and hides them too when GNOME is set to hide notifications on the lock screen. Media keys work on a locked screen with or without Spaces |
| A player names a hostile cover | Only shown when titles are. A regular local file, or https only if the user turned that on; PNG or JPEG only, at most 8 MB and 2048 px, refused before memory for it is taken, at most one decode in 1.5 s (`lock/art.js`) |
| Controls on the lock screen | They reach only the media player over MPRIS. Nothing takes the keyboard; a click beside them asks for GNOME's prompt |
| Secrets in the clipboard history | Off by default, memory only, never written to disk, cleared on lock and disable; entries marked secret by password managers are skipped, also when GNOME offers them again without the mark because their app has quit. A secret nobody marked cannot be recognised |
| Commands run by accident or by injection | Commands are argument lists the user typed in preferences; never a shell string, never built from search text, file names or window titles. Destructive actions ask first |
| Imported profiles | Untrusted input: validated field by field, size limited, cannot contain commands, only app ids of at most 50 apps that are already installed and shown in the app grid; never restored at login unless the user has used or chosen it |
| Private data on disk | Files in `~/.local/share/spaces/` are mode 0600. Exports leave out window titles |
| Private data in logs | No titles, clipboard, file names or notification text in the log |
| Network | No module uses the network unless the user turns on that exact feature. One exception: the cover a media player names by https is loaded in quick settings and widgets, as GNOME's date menu does already |
| Losing work | Spaces closes a window only when the user presses its close button or Delete on it: one press, one window, and through the app's own close request, so it can still ask to save. It never ends a process |
| Losing settings | GNOME settings are snapshotted before the first change and put back on switch-off or uninstall |
| Downloaded models | Only by a script the user runs, over HTTPS, with a pinned SHA-256 |

## Reviews

Each by someone who had not written the code. What was found is fixed unless it says otherwise.

| What | Most serious finding |
|---|---|
| Everything up to Control | none that exposed the session; fixes in 9d07104, cfc369d, c1e60db. Left: Glass reads the user's own wallpaper without a limit on its pixels |
| Tiling, Monitors | unplugging a monitor with tiles ended the Shell, and with it the session (ba04e48) |
| Lock | a media player with about 20 new titles a second hung the locked Shell for good: nothing was shown, but only another terminal or the power button helped. `tests/lock-hostile.js` repeats it with 200 |
| Widgets | watching a systemd unit that is not running could end in an endless loop of the Shell and systemd: reading a unit loads it, which is news about it. Now it is never read (`widgets-data.js`). Left: switched off within moments of switching on, GNOME's calendar code complains in the log |

Not reviewed or tried: the real GDM, fingerprint, suspend, switching users, the on-screen keyboard, hostile picture
decoders, real browsers as players.

## Tests must not touch the real session

The nested Shell runs on a private session bus **and** a private system bus with mocks (`tests/harness/`). On the real
system bus it would join the real login session and could lock it, or switch real Wi-Fi, Bluetooth or brightness.
