# Agent / Model / Level / Permission Routing Matrix

Choose a combination from the task shape. Override defaults in project metadata when the user has a standing preference.

| Task shape | Agent | Model & reasoning | Permission | Why |
|---|---|---|---|---|
| Complex architecture, cross-file refactor, design scripts | `codex` or `claude` | Flagship + `high` / `xhigh` | `workspace-write` | Strongest reasoning and tooling stability |
| Visual drafts, frontend iteration, screenshot review | `antigravity` or `codex` | Multimodal flagship + `medium` / `high` | `workspace-write` | Strong visual judgment |
| Read-only research, codebase walkthrough | `claude`, `qwen`, or `grok-build` | Fast mid-tier + `low` / `medium` | `read-only` | Low cost, no write risk |
| Batch docs or cost-sensitive execution | `qwen`, `dsh`, or `zcode` | Regional flagship + `medium` | `workspace-write` | Network and quota friendly |
| High-risk actions (global installs, network egress, deletes) | any | Match the task | `ask-on-risk` | Forces `blocked_needs_input` for Claw review |
| Offline CI / local smoke tests | `mock` | n/a | any | Deterministic, no API keys |

## Session reuse rules

- Same task, small follow-up, fewer than ~15 turns: `pac session send` on the existing session.
- Context bloat, derailment, or a new submodule: new session + `--ref <old_session_id>`.
- Switching Project Agents: new session with the new `--agent` + `--ref <old_session_id>`.
- History lookup only: `pac-ro search/read`. Do not wake the old process.
