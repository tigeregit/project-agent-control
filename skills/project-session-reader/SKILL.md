---
name: project-session-reader
description: Read-only progressive search over past sessions within the CURRENT project directory across all Project Agents (Codex, Claude Code, Qwen Code, Antigravity, Grok Build, DSH, ZCode) via `pac-ro`.
license: MIT
compatibility: Requires Node.js >=22.13.0 and pac/pac-ro CLI. Runs on Windows, macOS, Linux, and WSL2. Scope is the current project directory; access is read-only through pac-ro.
metadata:
  version: "0.1.0"
  repository: "https://github.com/tigeregit/project-agent-control"
  author: "tigeregit"
allowed-tools: Bash(pac-ro:*)
---

# Project Session Reader (Read-Only)

Use this skill when you need history from earlier work in the **current** project directory. The only allowed interface is `pac-ro`.

## When to Use

- The prompt references a prior `session_id` (for example a `--ref` from an earlier design or coding pass).
- You need historical design tokens, file paths, root-cause notes, or acceptance evidence from earlier sessions in this same project.
- You switched tools (Codex → Claude Code, and so on) and must recover decisions made by a different Project Agent.

## Strict Progressive Disclosure Workflow

Never dump a full transcript into context. Always go through these three layers:

1. **Overview** — `pac-ro list --json`  
   Returns session IDs, agents, titles, statuses, one-line summaries, and touched files.

2. **Targeted search** — `pac-ro search "<keywords>" --limit 5 --json`  
   Uses SQLite FTS5 `trigram` when the query is at least 3 characters (English or Chinese substrings). Shorter queries fall back to substring `LIKE` search. Add `--session <id>` or `--role user|assistant|tool` to narrow hits.

3. **Bounded read** — `pac-ro read <session_id> --summary` or `pac-ro read <session_id> --turns <start>:<end>`  
   Read only the summary, a turn range, or `--artifacts`. Default output is capped (`--max-chars`, default 6000). Tool payloads stay collapsed unless you pass `--include-tool-output`.

## Guardrails

- Scope is the current project directory only. `pac-ro` always binds to the process working directory. Do not pass `--cwd`, `--project`, or `--db`, and do not query another project path.
- Access is read-only. Never modify `.pac/sessions.sqlite` or any other project's files.
- If `pac-ro` is missing, stop and report that the control plane is not installed. Do not invent historical decisions.
- Prefer the smallest read that answers the question. If a search hit is enough, do not open more turns.
