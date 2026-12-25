# Escalation Policy

When a Project Agent enters `blocked_needs_input`, decide whether the Claw Agent may proceed or must ask the human user.

## Claw Agent may decide without asking

- Create or edit source, previews, and temporary scripts **inside the current project directory**.
- Run read-only checks, tests, and local screenshot verification.
- Install project-local, reversible development dependencies.
- Choose technical implementation details that do not change the agreed deliverable.

## Must escalate to the human user

- Delete files outside the project, physically purge a project (`--purge`), or overwrite user-supplied original assets.
- Change the system global environment, request administrator elevation (`sudo` / UAC), or run an untrusted remote script.
- Change the core deliverable or aesthetic direction, drop required copy, or proceed when size/spec is unknown.
- Send email / WeChat / Feishu messages to third parties, `git push` to a public remote, spend extra API or asset budget, or switch to a higher-cost model pool.

## How to escalate

1. Read `pac session status <id> --json` and quote the block reason.
2. Ask the user one short question with 2-3 concrete options.
3. After the answer, run `pac session approve <id> --allow|--deny --note "..."` or send a clarified follow-up prompt.
4. Never approve a purge, public publish, or paid action from silence or an ambiguous reply.
