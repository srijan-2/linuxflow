@AGENTS.md

- Resuming: read `docs/STATUS.md`, then `git log --oneline -20`.
- Verify with the skill in `.claude/skills/verify/`.
- Agents work in their own worktree under `.claude/worktrees/`, one module each. The lead owns `extension.js`,
  `modules.js`, `ui/`, the main schema, `tests/harness/`, `tests/run-all.sh` and `docs/`.
