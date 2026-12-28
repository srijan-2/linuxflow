---
name: verify-visual
description: Judge the rendered look and motion of Spaces from screenshots and film strips. Use for any change that can be seen.
---

# Verify looks and motion

In a test: `await shot('dock-dark')`, `await film('dock-open', () => dock.show())`. Results land in `tests/out/`.

Take each screen in: dark and light · 1920×1080 and 1280×720 · text at 1.5 · high contrast · longest and emptiest content.

Open every picture and go through: aligned to the 4 px steps? · inner radius = outer − padding? · text cut or touching an
edge? · readable over the brightest and darkest part of the picture? · focus visible? · more than one accent-coloured
thing competing? · anything of GNOME's own theme showing through?

In a contact sheet, left to right, top to bottom: does it start where the thing really was, end exactly in place, without
a jump, a flash or a frame in the wrong size?

A film shows shape and order, never smoothness: the headless Shell is not tied to a display. For cost use
`frameTimes()`, budget 8 ms. For smoothness ask the user to look.
