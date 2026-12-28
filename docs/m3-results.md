# M3 results (2026-12-25)

Card shelf (`src/shelf.js`, the only private-API file). **Not installed in the real session. Visual sign-off is yours.**

| Acceptance (phase0 §11) | Result in headless Shell |
|---|---|
| O1 live card per workspace | Pass (GNOME's own live clones) |
| O2 names, one active marker, long names ellipsize | Pass |
| O3 one click switches, on card or name | Pass (virtual pointer) |
| O4 1, 4, 10 workspaces at 1080p and 720p, nothing off screen | Pass |
| Minimized badges, updating while open, "+N" past three | Pass |
| Disable returns the stock strip; enable with overview open | Pass |
| With Ubuntu Dock and Tiling Assistant enabled | Pass at 1080p |

Card size: 202×110 at 1080p (185×101 with ten), 154×83 at 720p (121×65 with ten).

**Fixed during M3:** badges never appeared for windows on other workspaces, because GNOME skips its minimize signal there.

**Differs from the plan**
- Cards shrink to fit; the planned scrolling row below 144 px is not built (matters only for many workspaces on small screens).
- No "+" tile or card menu: creating, renaming and deleting stay in the top-bar menu.
- Badges are indicators; dragging them is M4.

**Not tested:** dragging windows onto cards, create/delete animation with captions (captions may lag the card's slide; M4),
light theme, large text, touchpad, screen lock, your other extensions.
