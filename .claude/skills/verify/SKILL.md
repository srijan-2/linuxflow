---
name: verify
description: Verify a change to Spaces in an isolated GNOME Shell. Use after any change in src/, lock/ or tests/, and before saying that something works.
---

# Verify a change

1. **Narrow**: `tests/run-all.sh unit`, then `tests/run-all.sh <module>`. Core files (`extension.js`, `modules.js`, `ui/`,
   `workspaces.js`, `shelf.js`): also `core`, `lifecycle`, `shelf`, `drag`, `input`.
2. **Look**: open the module's pictures in `tests/out/` with the Read tool. A passing check does not see a clipped label.
3. **Try to break it**: turn it off in the middle, broken settings, no windows, twelve windows, keyboard only.
4. **Everything**: `tests/run-all.sh` in the background before a merge or a release.
5. **Record**: update the feature's row in `docs/STATUS.md` with the evidence level from `docs/TESTING.md`.

Only `tests/harness/run.sh` may start a Shell. A failed run leaves its full log in `tests/out/failed.log`.
If a run hangs at the start, two other Shells hold the slots; it goes on by itself.

New behaviour needs a check that fails without it. Watch it fail once.

Related: `verify-visual`, `verify-lock`, `verify-restore`, `verify-release`.
