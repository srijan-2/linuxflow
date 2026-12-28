# M8 results (2026-12-25)

Preferences, docs, licence, packaging. **Not installed in the real session, not published anywhere.**

| Item | Result (`tests/run-all.sh`, all passed) |
|---|---|
| Shortcuts can be set in preferences; the recorded one works | Pass, in the real preferences window |
| A combination GNOME already uses cannot be recorded | Pass (GNOME takes it first) |
| `./package.sh` builds the zip, with LICENSE; `install.sh` installs that zip | Pass |
| README covers install, use, save/restore, data, recovery, licence | Written |

- Version is now `0.1.0`. It had stayed at `0.1.0-m2`: earlier version bumps silently did not apply.
- The preferences test clicks at fixed positions in the window, so a layout change there means updating the test.
- Not done: translations (English only), publishing to extensions.gnome.org (not reviewed against its rules, no
  project URL in `metadata.json`), a copyright holder name in the licence notices.

What is still unproven is listed in [checklist.md](checklist.md).
