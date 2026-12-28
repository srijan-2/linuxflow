# M2 results (2026-12-25)

Workspace model, create/delete/rename/reorder (panel menu, optional shortcuts), persistence. **Not installed in the real session.**

| Acceptance (phase0 §11) | Result in headless Shell |
|---|---|
| W1 create: stays, survives relogin | Pass |
| W2 delete: windows survive and go where the dialog says; last one protected | Pass |
| W3 rename: Enter saves, Esc cancels, survives relogin | Pass |
| W4 reorder: windows, name and id move together | Pass by menu and shortcut; drag is M4 |
| W5 empty workspaces persist | Pass for disable/enable and a second Shell on the same home; real lock and reboot untested |

Also covered: changes made by other tools are followed; names restored on uninstall unless edited since.
Run: `tests/run-all.sh` (3 of 3 clean).

**Fixed during M2**
- Enter in the rename box would have pressed Cancel.
- The panel menu would not open (empty until opened), and later showed a stale list after actions.
- `tests/run-all.sh` could print "ALL PASSED" with failures (`set -e` ignores `! grep`). M1's results were read line by line and were clean; its log-error check had not been effective, and is now.

**Limits**
- The relogin test is a second Shell on the same home, not a real logout or reboot.
- After a restart, names match workspaces by position.
- Untested: mouse clicks on the menu (items were activated in code), your extensions, preferences window.
