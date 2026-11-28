@AGENTS.md

# Claude-specific notes

- Build, test, layer rules, architecture and how-tos are in AGENTS.md (imported above); do not duplicate them here.
- Use bun for every script (see AGENTS.md). `bun run version:bump` runs before every push, and pushing needs the owner's go-ahead.
- Private local facts (machine paths, ports of other tools, handoff notes) live in the git-ignored `CLAUDE.local.md`; never copy them into committed files.
