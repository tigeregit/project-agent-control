# Prompt Translation Templates

Translate every user request into a 4-part Project Agent prompt. Keep the user's hard constraints verbatim. Do not paste full historical transcripts.

## Shared 4-Part Contract

```text
[Role & Deliverable Contract]
State the role and the exact artifacts to produce, including file paths and formats.

[Workspace Context & Session Pointers]
Working directory: <project_root>
Directory convention: <relevant folders>
If history matters: prior session_id=<id>. Use the project-session-reader skill and pac-ro list/search/read. Do not guess past decisions.

[Constraints & Degrees of Freedom]
Hard constraints:
- <non-negotiable requirements>
Freedom:
- <what the agent may decide>
Escalation:
- If a human decision is required, stop and emit a [NEEDS_DECISION] block with 2-3 concrete options.

[Verification & Acceptance Evidence]
- <real checks to run before finishing>
- Report exact output paths and verification results.
```

## Coding

- Deliverable contract: working code, tests, and the command used to verify them.
- Hard constraints: language/runtime, public API, files that must not change.
- Verification: run the project's test or typecheck command and quote the result.

## Design

- Deliverable contract: editable source (for example layered PSD or HTML/CSS) plus a preview image.
- Hard constraints: exact copy, dimensions, brand colors, forbidden edits to original assets.
- Verification: render a preview, check clipping/contrast, and confirm editable layers or source files exist.

## Research

- Deliverable contract: a short findings note with sources and open questions.
- Permission profile: prefer `read-only`.
- Verification: cite the files or URLs actually inspected.
