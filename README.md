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

## Install from this repository

```bash
npm install
npm run build
npm install -g .
pac doctor
pac --help
pac-ro --help
```

On a slow or restricted network:

```bash
npm install --registry=https://registry.npmmirror.com
npm run build
npm install -g . --registry=https://registry.npmmirror.com
npm install -g acpx --registry=https://registry.npmmirror.com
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
pac project create <slug> [--path <dir>] [--title <name>] [--domain coding|design|research|ops] [--tags a,b] [--git-init] [--adopt]
pac project list [--status active|archived|missing] [--tag <t>] [--sort recent|name] [--limit N]
pac project search <query>
pac project inspect <id|slug>
pac project move <id|slug> <new_path> [--stop-sessions]
pac project rename <id|slug> [--slug <s2>] [--title <t2>]
pac project archive <id|slug>
pac project delete <id|slug> [--purge --confirm <slug>]
pac project init-skills <id|slug>
```

`create` writes `.pac/project.yaml`, `.pac/sessions.sqlite`, and injects `project-session-reader` into `.agents/skills/`, `.claude/skills/`, and related project skill directories. `delete` soft-deletes into `~/.pac/trash/` unless `--purge --confirm <slug>` is given. `move` refuses while any session is `running`.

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

`pac-ro` opens only the current project's `.pac/sessions.sqlite` with `readOnly: true`, resolves the project root with `realpath`, and rejects path traversal or symlink escapes.

Search uses SQLite FTS5 `trigram` for queries of 3+ characters (English and Chinese substrings). Shorter queries fall back to `LIKE`.

## Adapters

| Agent | Adapter |
|---|---|
| `codex`, `claude`, `qwen`, `antigravity`, `grok-build`, `dsh` / `deepseek-harness` | `acpx` |
| `zcode` | `zcode --prompt --resume --cwd --mode --json` |
| `mock` | deterministic offline adapter for CI |

## Development

```bash
npm run build
npm test
```

Override the global registry and home directory in tests or sandboxes with `PAC_HOME`.

## License

MIT
