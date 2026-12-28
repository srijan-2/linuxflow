# Product

Spaces makes a GNOME desktop feel like one designed thing: named workspaces that stay, windows that move with intent,
one visual language, and working environments you can switch between. Success: its author prefers it every day.

- **For** a developer on a laptop with Ubuntu 24.04, GNOME 46 on Wayland, integrated graphics, touchpad, one screen,
  sometimes more.
- **Stance**: extend GNOME, don't replace it. Every part can be turned off by itself and leaves nothing behind.
- **Order of priorities**: the user's work and session security · stability · usefulness · speed · looks.

| Part | One line | Requirements |
|---|---|---|
| Spaces (core) | named, lasting workspaces with live cards | A |
| Flow | apps go where they belong; fullscreen, recent order, app overview | A |
| Profiles | save and switch whole working environments | K |
| Motion | one motion language for windows and Shell surfaces | C |
| Glass | one look for Spaces and GNOME's own surfaces | E |
| Depth | layered, moving, time-aware wallpapers; lock screen in `spaces-lock` | D |
| Dock | launch and switch | F |
| Tiling | snapping, shared dividers, task groups, focus switcher | G |
| Command | one keyboard box for everything | H |
| Control | quick settings, on-screen displays, focus mode, notifications | I |
| Widgets | optional desktop widgets | J |
| Monitors | separate workspaces per monitor (experimental) | B |

Details and acceptance criteria: [ROADMAP.md](ROADMAP.md). State: [STATUS.md](STATUS.md).

**Not promised**: restoring documents, tabs, unsaved text or running terminal processes; true per-monitor workspaces
(Mutter has one global set); effects inside GNOME's password prompt.
