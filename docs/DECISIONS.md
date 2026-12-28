# Decisions

Newest first. Earlier ones are in `phase0-report.md` and the `m*-results.md` files.

| Date | Decision | Why | Cost |
|---|---|---|---|
| 2026-12-28 | One local depth model (Depth-Anything-V2-Small, quantised ONNX, 27 MB, Apache-2.0) for both layering and parallax | Tried on six stock pictures: clean silhouettes on photos and illustrations, 2.1-4.0 s once per picture on this CPU. U2-Net-p (0.4-0.7 s) missed or mangled the subject on three of six | Needs Python with onnxruntime and about 1.5 GB of memory for a few seconds; optional, everything works flat without it |
| 2026-12-28 | Lock screen code in a second, small extension | GNOME itself guarantees that nothing else of Spaces runs while locked | Two things to install; the installer handles it |
| 2026-12-28 | Modules inside one extension, each with its own switch, schema and page | Shared look and workspace ids, one install | A crash in native code affects all; hence the crash guard |
| 2026-12-28 | Every new module is off after an update | An update must not change a desktop that works | Has to be discovered in preferences |
| 2026-12-28 | Generated stylesheet instead of static CSS for colours | St in GNOME 46 has no CSS variables; accent and appearance change at run time | Restyle of the Shell on each change (rare) |
| 2026-12-28 | Tests run on a private system bus with mocks | On the real bus a nested Shell joins the real login session and could lock it or switch real devices | Mocks have to be kept up |
| 2026-12-28 | Frame cost instead of frame rate as the automatic measure | The headless clock is not tied to a display | Smoothness still needs eyes on the real screen |
| 2026-12-28 | Agents instead of a Dynamic Workflow run | The CLI has the feature, but this session was not given the Workflow tool. The saved scripts follow the documented format and have not been run | |
