# Security

## What is protected

The locked session, the user's open work, the user's GNOME settings, and private data that passes through the desktop
(window titles, clipboard, notifications, file names).

## Threats and rules

| Threat | Rule |
|---|---|
| Something on the lock screen reveals or controls the session | The main extension runs in session mode `user` only. Only `spaces-lock` runs while locked, and it has no window previews, search, launcher, clipboard, commands or notification contents |
| Weakened authentication | `spaces-lock` never touches the authentication prompt, never draws anything that looks like one, never handles its key events, and leaves GNOME's blur and prompt in place when the prompt is shown |
| The lock screen fails to appear because of our code | Everything in `spaces-lock` is in a `try`; on any error it removes itself and GNOME's own lock screen remains |
| Someone in the room reads what is playing | The media card shows title and artist by default, as phones do. It has a switch of its own, and hides them too when GNOME is set to hide notifications on the lock screen. Media keys work on a locked screen with or without Spaces |
| Secrets in the clipboard history | Off by default, memory only, never written to disk, cleared on lock and disable; entries marked secret by password managers are skipped, also when GNOME offers them again without the mark because their app has quit. A secret nobody marked cannot be recognised |
| Commands run by accident or by injection | Commands are argument lists the user typed in preferences; never a shell string, never built from search text, file names or window titles. Destructive actions ask first |
| Imported profiles | Untrusted input: validated field by field, size limited, cannot contain commands, only app ids of at most 50 apps that are already installed and shown in the app grid; never restored at login unless the user has used or chosen it |
| Private data on disk | Files in `~/.local/share/spaces/` are mode 0600. Exports leave out window titles |
| Private data in logs | No titles, clipboard, file names or notification text in the log |
| Network | No module uses the network unless the user turns on that exact feature |
| Losing work | Spaces closes a window only when the user presses its close button or Delete on it: one press, one window, and through the app's own close request, so it can still ask to save. It never ends a process |
| Losing settings | GNOME settings are snapshotted before the first change and put back on switch-off or uninstall |
| Downloaded models | Only by a script the user runs, over HTTPS, with a pinned SHA-256 |

## Tests must not touch the real session

The nested Shell runs on a private session bus **and** a private system bus with mocks (`tests/harness/`). On the real
system bus it would join the real login session and could lock it, or switch real Wi-Fi, Bluetooth or brightness.
