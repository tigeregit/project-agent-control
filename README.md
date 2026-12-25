# project-agent-control

Cross-platform CLI control plane for Claw Agents (OpenClaw, Hermes, and similar) to manage directory-scoped projects and orchestrate Project Agent sessions (Codex, Claude Code, Qwen Code, Antigravity, Grok Build, DSH, ZCode).

- `pac` — read/write control plane for Claw Agents
- `pac-ro` — project-scoped, strictly read-only session reader for Project Agents
- Skills in `skills/` are written in English

Chinese documentation: [README.zh-CN.md](README.zh-CN.md)  
Architecture plan: [docs/PLAN.md](docs/PLAN.md)  
Environment bootstrap (including Mainland China / Windows): [skills/claw-project-control/references/environment-setup.md](skills/claw-project-control/references/environment-setup.md)

## Requirements

- Node.js **>= 22.13.0** (built-in `node:sqlite`; no C++ / `node-gyp` toolchain on Windows)
- npm
- Git (recommended)
- `acpx` (required to drive live ACP-backed Project Agents; the `mock` adapter works offline)

If the machine does not already have these tools, follow the Skill reference above. On Windows in Mainland China, prefer the npmmirror Node.js and npm endpoints documented there.

## Install, upgrade, and uninstall

The CLI (`pac` / `pac-ro`) and the Agent Skills can be installed separately. Pin a version when you need a reproducible setup.

### CLI from this repository

```bash
npm install
npm run build
npm install -g .
pac doctor
pac --help
pac-ro --help
```

### CLI from GitHub

```bash
npm install -g github:tigeregit/project-agent-control
```

Version-pinned:

```bash
npm install -g github:tigeregit/project-agent-control#v0.1.0
```

After the package is published to npm:

```bash
npm install -g project-agent-control
npm install -g project-agent-control@0.1.0
```

### Upgrade the CLI

```bash
npm install -g github:tigeregit/project-agent-control
# or, once published:
npm install -g project-agent-control@latest
```

### Uninstall the CLI

```bash
npm uninstall -g project-agent-control
```

This removes the `pac` and `pac-ro` binaries. It does **not** delete project metadata.

### Keep or remove `~/.pac/` data

- Keep history: leave `~/.pac/` (or `$PAC_HOME`) in place. Reinstalling the CLI reuses the same registry, trash, and jobs.
- Remove history: after uninstalling the CLI, delete `~/.pac/` only when you no longer need the project registry or soft-deleted projects.

```bash
# retain data (default)
npm uninstall -g project-agent-control

# remove CLI and local control-plane data
npm uninstall -g project-agent-control
rm -rf ~/.pac
```

On Windows PowerShell, remove data with `Remove-Item -Recurse -Force "$env:USERPROFILE\.pac"`.

### Agent Skills (`npx skills`)

```bash
npx skills add tigeregit/project-agent-control
npx skills add tigeregit/project-agent-control@v0.1.0 --skill claw-project-control
npx skills check
npx skills update
npx skills remove claw-project-control
npx skills remove project-session-reader
```

Use `-g` for a user-wide install. `npx skills check` reports updates without changing files.

### OpenClaw and Hermes

OpenClaw Git installs need `SKILL.md` at the source root, so install each skill directory after cloning:

```bash
git clone https://github.com/tigeregit/project-agent-control.git
cd project-agent-control
openclaw skills install ./skills/claw-project-control
openclaw skills install ./skills/project-session-reader
```

To pin a tag, `git checkout v0.1.0` before those install commands. Remove a Git/local OpenClaw skill by deleting its directory under the agent workspace `skills/` folder.

Hermes:

```bash
hermes skills install tigeregit/project-agent-control/skills/claw-project-control
hermes skills install tigeregit/project-agent-control/skills/project-session-reader
hermes skills check
hermes skills update
hermes skills uninstall claw-project-control
hermes skills uninstall project-session-reader
```

### Project workspace skills

`pac project create` and `pac project init-skills` inject `project-session-reader` only at `<project>/.agents/skills/project-session-reader/SKILL.md`. They do not create `.claude/`, `.codex/`, or `.qwen/` skill trees.

Remove only the injected reader with:

```bash
pac project remove-skills <project>
```

Unrelated skills in the same project stay in place. If an older pac version also copied the reader into `.claude/`, `.codex/`, or `.qwen/`, `remove-skills` deletes only those leftover `project-session-reader` folders.

Pass `--no-skills` on `pac project create` to skip project injection.

### Optional global `project-session-reader`

Installing into the home directory is **opt-in**. Ask before writing `~/.agents`. If the user does not answer, leave the home directory unchanged and keep the reader project-local.

```bash
pac skills install-reader --global
pac skills remove-reader --global
```

`install-reader --global` writes `~/.agents/skills/project-session-reader/SKILL.md`. When that file already exists, `pac project create` skips the per-project `.agents/` copy unless `--project-skills` is passed. `pac project create` and `pac doctor` never write to `~/.agents` automatically. `remove-reader --global` deletes only the global `project-session-reader` directory.

Override the global Agent Skills root in tests or sandboxes with `PAC_AGENTS_HOME` (defaults to `~/.agents`, respecting `HOME` / `USERPROFILE`).

### Mainland China / restricted networks

```bash
npm install --registry=https://registry.npmmirror.com
npm run build
npm install -g . --registry=https://registry.npmmirror.com
npm install -g github:tigeregit/project-agent-control --registry=https://registry.npmmirror.com
npm install -g acpx --registry=https://registry.npmmirror.com
npx --registry=https://registry.npmmirror.com skills add tigeregit/project-agent-control
```

## Quick start

```bash
pac doctor --json
pac project create serum-poster --domain design --tags poster,psd --json
pac session create serum-poster --agent mock --title "layout pass" --json
pac session send <session_id> --prompt "Draft the first layout" --json
pac-ro list --json
```

Use `--agent codex` (or `claude`, `qwen`, `antigravity`, `grok-build`, `dsh`, `zcode`) when the matching runtime and `acpx` are installed.

## Project commands

```text
pac project create <slug> [--path <dir>] [--title <name>] [--domain coding|design|research|ops] [--tags a,b] [--git-init] [--adopt] [--no-skills] [--project-skills]
pac project list [--status active|archived|missing] [--tag <t>] [--sort recent|name] [--limit N]
pac project search <query>
pac project inspect <id|slug>
pac project move <id|slug> <new_path> [--stop-sessions]
pac project rename <id|slug> [--slug <s2>] [--title <t2>]
pac project archive <id|slug>
pac project delete <id|slug> [--purge --confirm <slug>]
pac project init-skills <id|slug>
pac project remove-skills <id|slug>
pac skills install-reader --global
pac skills remove-reader --global
```

`create` writes `.pac/project.yaml`, `.pac/sessions.sqlite`, and injects `project-session-reader` into `.agents/skills/` only. If `~/.agents/skills/project-session-reader/SKILL.md` already exists, `create` skips the per-project copy unless `--project-skills` is passed. `--no-skills` skips injection. `remove-skills` deletes the project `project-session-reader` directory and any leftover copies from older versions. `delete` soft-deletes into `~/.pac/trash/` unless `--purge --confirm <slug>` is given. `move` refuses while any session is `running`.

## Session commands

```text
pac session create <project> --agent <a> [--model <m>] [--level <l>] [--perm <p>] [--title <t>] [--ref <sess_id,...>]
pac session send <session_id> (--prompt "..." | --file <path>) [--async]
pac session resume <session_id> --prompt "..."
pac session status <session_id> [--json]
pac session wait <session_id> [--timeout 120]
pac session approve <session_id> --allow|--deny [--note "..."]
pac session list [project] [--agent <a>] [--status <s>]
pac session rename <session_id> --title "..."
pac session cancel <session_id>
pac session close <session_id> [--complete]
pac session delete <session_id>
pac session sync-native <project>
```

Session statuses: `created`, `running`, `idle`, `blocked_needs_input`, `completed`, `failed`, `canceled`.

`--async` returns a `run_id` immediately so IM channels with short timeouts can acknowledge first and poll later.

## Read-only reader

```text
pac-ro list [--agent <a>] [--limit 20] [--json]
pac-ro search "<query>" [--session <id>] [--limit 8] [--max-chars 2000]
pac-ro read <session_id> --summary
pac-ro read <session_id> --turns 4:8
pac-ro read <session_id> --artifacts
```

`pac-ro` always binds to `process.cwd()`, opens only the current project's `.pac/sessions.sqlite` with `readOnly: true`, resolves the project root with `realpath`, and rejects `--cwd`, path traversal, or symlink escapes.

Search uses SQLite FTS5 `trigram` for queries of 3+ characters (English and Chinese substrings). Shorter queries fall back to `LIKE`.

## Adapters

| Agent | Adapter |
|---|---|
| `codex`, `claude`, `qwen`, `antigravity`, `grok-build`, `dsh` / `deepseek-harness` | `acpx` |
| `zcode` | `zcode --prompt --resume --cwd --mode --json` |
| `mock` | deterministic offline adapter for CI |

## Development

```bash
npm run validate:skills
npm run typecheck
npm run build
npm test
npm pack --dry-run
```

Override the global registry and home directory in tests or sandboxes with `PAC_HOME`. Override the global Agent Skills root with `PAC_AGENTS_HOME`.

## License

MIT
