# Status

Resume here. Requirements and acceptance criteria are in [ROADMAP.md](ROADMAP.md), evidence levels in
[TESTING.md](TESTING.md).

States: **pending** · **implementing** · **integrated** (merged, tests pass) · **verified** (acceptance shown at the
level named) · **partial** · **experimental** · **blocked**.
Nothing here is verified on real hardware or in the real session unless the Evidence column says "hardware".

## Now

| Work | Where | State |
|---|---|---|
| Foundation: modules, theme, harness | main | done |
| Profiles (K) | main | merged |
| Glass, Flow, Motion, Depth | `.claude/worktrees/<name>`, branch `module/<name>` | implementing |
| Dock, Command, Control | same | implementing |
| Tiling, Widgets, Lock, Monitors | | pending |
| Reviews: security, performance, visual, regression | | pending |
| Installer for two extensions, README, package | | pending |

Merge order: Glass → Flow → Motion → Depth → Dock → Command → Control → Tiling → Widgets → Lock → Monitors. After each
merge: `tests/run-all.sh together`, `core`, and the module's own test. The whole suite before a release.

## Baseline (2026-12-28)

v0.1.0 as handed over: 323 checks, all passed, 9 min 50 s, i7-1065G7. Installed copy identical to the repository.

## Ledger

### A · Spaces

| ID | State | Files | Evidence | Limits, remaining |
|---|---|---|---|---|
| A1-A10 core | verified | `workspaces.js` `shelf.js` `indicator.js` `extension.js` | nested: `shell-*.js`; hardware: works after enabling, new Chrome windows open per workspace (the user, 2026-12-25) | hardware checklist open; Spotify one-window behaviour not confirmed in real use |

### K · Profiles

| ID | State | Files | Evidence | Limits, remaining |
|---|---|---|---|---|
| K1 several profiles | verified | `session.js` `store.js` `prefs/profiles.js` `indicator.js` | nested `modules/profiles.js` | |
| K2 contents | partial | `placing.js` `layout.js` | nested | tiling and assignments need their modules to call `session.addPart` |
| K3 switching | verified | `session.js` `placing.js` | nested | |
| K4 progress, cancel, retry | verified | `report.js` `session.js` | nested | |
| K5 no duplicates | verified | `session.js` | nested; ten GNOME apps by a one-off script | an app without StartupNotify started moments before a restore can start twice; not tried: Firefox, VS Code, snaps, Electron, tray apps |
| K6 missing app, resolution, monitor | verified | `placing.js` | nested, two virtual monitors | un-maximising after a restore does not give the old size |
| K7 import, export | verified | `layout.js` `store.js` | offline hostile inputs, nested import dialog | the export dialog itself was not driven |
| K8 login restore | verified | `session.js` | simulated logins | real login open |
