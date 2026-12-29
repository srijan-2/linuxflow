---
name: verify-lock
description: Verify the lock screen extension spaces-lock without ever locking the real session. Use for any change in lock/.
---

# Verify the lock screen

Run `tests/run-all.sh lock`. It locks the **nested** Shell against mocked GDM and logind. Never call lock on the real
session and never run a nested Shell outside the harness: it would join the real login session.

Must hold after every change:

- In locked state the main extension is off, and `spaces-lock` is the only Spaces code running.
- The prompt is GNOME's: same actors, same position, keyboard focus in the password field, first typed letter not lost.
- Programs of the user that flood the session bus do not stop the prompt (`tests/lock-hostile.js`).
- An exception thrown in any method of `spaces-lock` leaves a complete GNOME lock screen.
- Nothing shows window contents, titles, clipboard or notification text. The media title obeys its switch.
- Suspend, monitor change and lock again while the animation runs.

What this cannot prove: real authentication, fingerprint, suspend and resume, GDM. Those are in `docs/checklist.md`.
