# M7 results (2026-12-25)

Opt-in restore at login. **Not installed in the real session.**

Tested as seven runs of the headless Shell sharing one HOME and runtime directory, each a new Shell process standing
in for a login, with stand-in apps. Run: `tests/run-all.sh`.

| Acceptance (R3) | Result |
|---|---|
| Off by default | Pass |
| Five logins: each app started exactly once, on its workspace | Pass (**simulated** logins, not reboots) |
| Never on unlock or re-enable (disable then enable in the same Shell) | Pass |
| An app that autostarts during the 10 s wait is not started again | Pass |
| Disabled during the wait (as a lock would): nothing starts | Pass |
| Preferences window opens with the switch | Pass |

**How it behaves**
- Waits 10 s after start. An autostarted app slower than that would be asked to start a second time; a
  single-instance app just raises its window.
- A screen lock during the wait or the restore ends it; it is not resumed. Use "Restore layout" instead.
- Turning the option on takes effect at the next login.
- If Spaces is off at login and enabled later in that session for the first time, it restores then.

**Not verified:** real reboots and logouts, a real lock screen, your real and autostart apps (aw-qt, Hidamari,
komorebi), slow startup on a cold boot.
