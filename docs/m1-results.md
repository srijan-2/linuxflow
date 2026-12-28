# M1 results (2026-12-25)

Skeleton, lifecycle, settings snapshot, install/uninstall/recovery. **Not installed in the real session.**

| Gate | Result |
|---|---|
| Settings logic (`tests/ownership.test.js`) | 9 checks pass, incl. corrupt snapshot |
| Install, then uninstall with no Shell running (recovery path) | Pass |
| First enable keeps every window in place | Pass |
| 100 disable/enable cycles in headless Shell | 100 clean, 0 extension errors |
| "Keep empty workspaces" off / on | Restores / takes over again |

Run: `tests/run-all.sh`.

- **Intermittent failures seen:** a few Shell runs stopped early. The one with a kept log showed a startup stall of 30 s+ against a 60 s kill. Limit raised to 240 s; 15 of 15 then passed (9-19 s each). The other early stops had no log, so the same cause is assumed, not proven.
- Changed from the M0 note: the spare empty workspace from dynamic mode is kept, because M1 has no way to create one.
- Not tested: preferences window, a real screen lock, login startup, your installed extensions, memory growth over the 100 cycles.
- M1 has no visible UI. Installed now, it would only fix the number of workspaces until M2 adds "new workspace".
