---
name: verify-release
description: Check packaging, installation, update and removal of Spaces before handing it over.
---

# Verify a release

1. `git status` is clean, `docs/STATUS.md` is current, version in `src/metadata.json` and `lock/metadata.json` agree.
2. `./package.sh <temporary directory>`; list both zips: every imported file is in, no tests, no stray files.
3. `tests/run-all.sh install`: fresh install, update from v0.1.0 with data, uninstall with and without a Shell, twice.
4. The whole suite, once, alone on the machine.
5. README says what each module does, what it cannot do, and how to recover.

Do not run `./install.sh` for the user. Tell them the command, that it needs a new login, and what to try first
(`docs/checklist.md`).
