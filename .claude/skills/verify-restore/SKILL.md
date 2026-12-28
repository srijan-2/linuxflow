---
name: verify-restore
description: Verify saving and restoring layouts and profiles. Use for changes in session.js, layout.js, report.js or the profile format.
---

# Verify restore

`tests/run-all.sh layout`, `auto`, `profiles`, `unit`.

Must hold: nothing is ever closed · an app that is open is never started again · restoring twice changes nothing · one
failing entry does not stop the rest · cancel works at any point · a file from v0.1.0 still loads · a damaged file is set
aside, not deleted · an imported file cannot run anything.

Stand-in GTK apps prove the logic. They do not prove Firefox, snaps, Android Studio or a real login: say so.
