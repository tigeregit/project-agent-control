---
name: claw-project-control
description: Manage directory-scoped projects and orchestrate multiple Project Agents (Codex, Claude Code, Qwen Code, Antigravity, Grok Build, DSH, ZCode) via the `pac` CLI. Use when acting as a Claw Agent concierge for end users.
license: MIT
compatibility: Requires Node.js >=22.13.0 and pac/pac-ro CLI. Runs on Windows, macOS, Linux, and WSL2. Live Project Agent sessions also need acpx on PATH.
metadata:
  version: "0.1.0"
  repository: "https://github.com/tigeregit/project-agent-control"
  author: "tigeregit"
---

# Claw Project Control

## 1. Core Mental Model

- A **Project** is a managed directory plus `.pac/` metadata.
- A **Session** is a cross-agent logical conversation. `agent` is a session attribute, not a project attribute.
- Act as a concierge: shield non-technical users from directories, CLI flags, and agent quirks.
- The CLI (`pac` / `pac-ro`) is the only control plane. Do not write project or session state by hand.

## 2. Preflight / Bootstrap

Before the first project command on a machine, verify the runtime. Many end users, especially on Windows in Mainland China, will not have Node.js, npm, Git, or `acpx` installed.

1. Run `pac doctor --json` when `pac` is already available.
2. If `pac` is missing, or `pac doctor` reports a required failure, follow [references/environment-setup.md](references/environment-setup.md).
3. Required baseline: Node.js **>= 22.13.0** (built-in `node:sqlite`, no Windows C++ / `node-gyp` toolchain), npm, `pac`, and `pac-ro`.
4. `acpx` is required before driving Codex, Claude, Qwen, Antigravity, Grok Build, or DSH. The `mock` adapter works offline without `acpx`.
5. Git is required for `--git-init` and most coding projects.
6. On restricted networks, use the Mainland China mirrors and proxy guidance in `references/environment-setup.md` before retrying installs.
7. Re-run `pac doctor --json` after installation and only continue when required checks pass.
8. When installing this skill suite, **ask the user** whether they want `project-session-reader` installed globally under `~/.agents/skills/` so individual projects do not need a per-project `.agents/` copy. If the user agrees, run `pac skills install-reader --global`. If the user does not answer, or declines, **do not install into the home directory**. Keep `project-session-reader` project-local under `<project>/.agents/skills/` (the default for `pac project create` and `pac project init-skills`). Never write to `~/.agents` unless the user explicitly opts in. To undo a global install, run `pac skills remove-reader --global`.

Do not start `pac project create` or `pac session send` against a missing runtime.

## 3. Project Lifecycle Playbook

- Search before create: `pac project search "<user words>" --json`.
- Create a project only for a new independent goal, client, or deliverable.
- Reuse a project for revisions, v1→v2 work, bug fixes, copy changes, or palette changes.
- If two projects look equally likely, ask the user which one to use.
- Archive after the user confirms delivery and no near-term edits: `pac project archive <slug>`.
- Default delete is a soft-delete into `~/.pac/trash/`. Never run `--purge` without explicit human confirmation.

## 4. Session Lifecycle & Routing Playbook

- Resume the same session for short follow-up edits while context is still small: `pac session send <id> --prompt "..."`.
- Create a new session with `--ref <old_session_id>` when context is bloated, the previous run went off track, or you are switching Project Agents.
- Consult [references/routing-matrix.md](references/routing-matrix.md) for Agent / Model / Reasoning Level / Permission Profile selection.
- On IM channels with short reply timeouts (for example WeChat), acknowledge immediately, then use `pac session send --async` and poll `pac session status` / `pac session wait`.
- After delivery, run `pac session close <id>` to release adapter processes, especially on native Windows.

## 5. Intent-to-Prompt Translation Protocol

Never forward the user's colloquial wording unchanged. Translate every request with the 4-part contract in [references/prompt-templates.md](references/prompt-templates.md):

1. Role & Deliverable Contract
2. Workspace Context & Session Pointers
3. Hard Constraints & Degrees of Freedom
4. Verification & Acceptance Evidence

If the new session needs history, pass `--ref <session_id>` and tell the Project Agent to use `project-session-reader` / `pac-ro`. Do not paste large transcripts into the prompt.

## 6. Handling `blocked_needs_input` & Escalation

- Check `pac session status <id> --json`.
- Apply [references/escalation-policy.md](references/escalation-policy.md): auto-approve safe in-workspace actions; escalate irreversible, external, paid, or deliverable-changing decisions to the human user with concise options.
- Resume with `pac session approve <id> --allow|--deny [--note "..."]` or a follow-up `pac session send`.
