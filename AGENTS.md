# Working on Spaces

GNOME Shell 46 extension (GJS, Wayland). Read `docs/ARCHITECTURE.md` (module contract), `docs/DESIGN.md`,
`docs/SECURITY.md` and `docs/TESTING.md` before changing code. State and open work: `docs/STATUS.md`.

## Never

- Install into, enable in, or change settings of the real session. No `./install.sh`, `gsettings set`, `dconf write` or
  `gnome-extensions enable` outside the harness. The user installs.
- Run a nested Shell any other way than `tests/harness/run.sh`: others reach the real system bus.
- Close the user's windows, end processes you did not start, publish, or upload anything.
- Claim more than was tested. Say which level of evidence a claim has (see TESTING.md).

## Always

- Check Shell API against the installed version, not memory. Extract its source with
  `gresource extract /usr/lib/gnome-shell/libshell-14.so /org/gnome/shell/ui/<file>.js`.
- Smallest complete change. Reuse what is in `src/` and what GNOME offers. No new dependency for a few lines.
- `SPDX-License-Identifier: GPL-2.0-or-later` in every source file. 4 spaces, single quotes, comments say why.
- Colours from `sp-*` classes only. Timing from `ui/motion.js`.
- Run your module's test and `tests/run-all.sh unit`, and look at the screenshots, before you say it works.
- A shortcut with a known limit gets a comment: `shortcut: <limit>, <when to do better>`.
