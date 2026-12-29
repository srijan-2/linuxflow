# Testing

```
tests/run-all.sh            everything (more than an hour one after the other)
tests/run-all.sh dock       only parts whose name contains "dock"
tests/harness/run.sh tests/modules/dock.js     one test, full output
```

## Kinds of evidence

Never present one as another.

| Level | Proves | Does not prove |
|---|---|---|
| **Offline** | logic, parsing, contrast, packaging | anything on screen |
| **Simulated** | our handlers react to injected events | that a touchpad or a user produces them |
| **Nested** | real compositor, real GTK clients, virtual mouse and keyboard, real Intel GPU | display pacing, touchpad, real services, real lock |
| **Hardware** | used by hand in the real session | |
| **Login** | real logout, lock, reboot | |

## Harness

`tests/harness/run.sh` starts `gnome-shell --headless` with its own HOME, dconf, session bus and a private **system** bus
with mocks (`mocks.py`: GDM, logind, UPower). At most two Shells run at once (`SLOTS`; three are fine on this machine), so parts can be started side by side. It installs what `package.sh`
builds, so tests run what ships. Options are listed at the top of the script.

Module tests live in `tests/modules/<name>.js`, export `run()`, and use `tests/harness/lib.js`:

| Helper | Use |
|---|---|
| `spaces('dock', …)` | turn Spaces on with exactly these modules |
| `check(name, ok, got)` · `until(fn, ms)` | assert · wait for a condition instead of sleeping |
| `press`, `type`, `pointer.click/drag/move` | virtual keyboard and mouse |
| `shot(name)` | screenshot in `tests/out/`. **Look at it** |
| `film(name, run)` | slow-motion recording and a 12-picture contact sheet of an animation. **Look at it** |
| `frameTimes(run)` | time per frame |
| `mock(path, iface, prop, value)` · `mockCalls()` | change a system service · see what was called on it |

`// run:` at the top of a module test says with which options it runs, one line for each run. `KEEP=1` there gives all runs
of that file one home, like one login after the other; `GLASS=1` is for tests that can also run with Glass on.

The run fails on any `FAIL`, `JS ERROR`, warning that mentions Spaces, or use of a disposed actor.

## Frame times

The headless frame clock is not tied to a display: the next frame starts as soon as the last is done. So
`frameTimes()` measures the **cost** of a frame, not smoothness. Under 8 ms leaves half of a 60 Hz frame free. Real
smoothness needs eyes on the real screen.

## Things that surprise in the harness

- A new virtual mouse's first press never reaches a client: move and click somewhere harmless first.
- A key binding works a moment after it is added; wait 200 ms.
- Wayland windows have no class and no parent at `window-created`; both are there at `shown`.
- `tests/modules/pages.js` opens every preferences page and leaves `prefs-<page>.png`; a new module is covered by being
  in `src/prefs/index.js`.
- `tests/depth.test.js` tries the real model only with `SPACES_DEPTH_PYTHON` and `SPACES_DEPTH_MODEL` set; else that part is skipped.
- `Mtk.Region.get_rectangle()` crashes GJS 1.80.
- Activating a window gives it the focus only 0.2 to 0.7 s later, also without Spaces. Wait for `focus_window` before a key.
- Every lock leaves one "Login Options" menu in `Main.uiGroup`. That is GNOME's own; do not look for it in ours.
- A nested Shell takes 11 of the 128 inotify instances a user has. `run.sh` blocks Evolution, online accounts and volume
  monitors, which would take as many again.
- The headless clock runs through animations too fast for `film()`'s defaults when they are short: use `{slow: 60, ms: 100}`.

## Every module test covers

1. Works with a real client and virtual input; keyboard-only use.
2. 20 × on/off leaves no signal, timer, actor, override or stylesheet behind.
3. Off in the middle of an animation or drag.
4. Broken settings values.
5. Animations off, high contrast, text at 1.5, 1280×720.
6. Screenshots looked at, dark and light.

## Not possible here

Real touchpad gestures, real lock and unlock, logout, reboot, real external monitors, Wi-Fi and Bluetooth hardware,
judging motion by eye. These are in [checklist.md](checklist.md).

## Messages that are GNOME's own

Seen in stock GNOME Shell 46.0 without Spaces, so a test must not provoke them by chance:

- `TypeError: record is undefined` in `workspaceAnimation.js` when a window appears while workspaces slide.
- One painted frame each time the minute changes, also with the screen off.
