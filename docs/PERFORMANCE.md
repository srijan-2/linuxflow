# Performance

Measured on 2026-12-29 and 30 with `tests/run-all.sh "module perf"`, nothing else running: i7-1065G7 on mains, GNOME Shell
46.0, **a headless Shell with one virtual 1920x1080 screen**, three windows, 4 workspaces. Budgets are in
`tests/modules/perf.js`; the test fails when one is exceeded.

| What | Without modules | All ten modules | Budget |
|---|---|---|---|
| Overview in and out, median / 95 % frame | 2.3 / 7.0 ms | 2.4 / 4.4 ms | 8 ms (median) |
| Switch workspace, median / 95 % frame | 1.7 / 4.1 ms | 2.9 / 5.6 ms | 8 ms (median) |
| CPU while nothing happens | 7 ms a second | no more than without | 15 ms a second more |
| Repaints while nothing happens | 0 | 0.1 a second at most, each module alone | 2 a second |
| Command palette, one letter, median / slowest | | 13.5 / 28 ms | 16 ms (median) |
| Memory over 40 times on and off, after the first 10 | | 312 -> 313 -> 313 MB | 0.2 MB each time |

At 60 pictures a second a frame has 16.7 ms.

- The idle numbers are at the edge of what can be measured: some came out below zero, because the Shell gets quieter after
  its start. They say "not noticeable", not "saves power".
- The palette took 23.5 ms a letter at first: it made up to 20 rows anew each time. Now rows are used again, and those
  below the visible part of the list follow right after the letter. The number does not contain that second part.
- Single effects (ribbon, dock, blur, divider, parallax) are in the ledger in [STATUS.md](STATUS.md), measured one by one.
- The Depth model needs 4 to 6 s and up to 650 MB for each new picture, in a process of its own that ends afterwards.

**Not measured:** a real screen, 4K or two screens under load, battery life, heat and fan, the lock screen's cost. See
[checklist.md](checklist.md), section 3.
