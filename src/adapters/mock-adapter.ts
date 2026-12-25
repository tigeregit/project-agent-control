import fs from "node:fs";
import path from "node:path";
import type { AgentAdapter, AdapterTurnRequest, AdapterTurnResult } from "./base.js";
import { killProcessTree } from "../core/process.js";

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseDirective(prompt: string, name: string): string | null {
  const re = new RegExp(`\\[MOCK:${name}(?::([^\\]]+))?\\]`, "i");
  const match = prompt.match(re);
  return match ? (match[1] ?? "") : null;
}

export class MockAdapter implements AgentAdapter {
  id = "mock";

  supports(agent: string): boolean {
    return agent === "mock";
  }

  ensureAvailable(): void {
    // Always available.
  }

  async runTurn(request: AdapterTurnRequest): Promise<AdapterTurnResult> {
    const prompt = request.prompt;
    const sleepMs = parseDirective(prompt, "SLEEP");
    if (sleepMs) {
      await sleep(Number(sleepMs) || 0);
    }
    if (parseDirective(prompt, "FAIL") !== null) {
      return {
        nativeSessionId: request.nativeSessionId ?? `mock_${request.sessionId}`,
        assistantText: "",
        stderrText: "mock adapter failed",
        exitCode: 1,
        events: [
          {
            role: "system",
            kind: "status",
            content: "mock adapter failed",
          },
        ],
        touchedFiles: [],
        artifacts: [],
      };
    }
    if (parseDirective(prompt, "BLOCK") !== null) {
      const detail = "Mock permission request: write outside approved profile";
      return {
        nativeSessionId: request.nativeSessionId ?? `mock_${request.sessionId}`,
        assistantText: detail,
        stderrText: "PERMISSION_PROMPT_UNAVAILABLE",
        exitCode: 5,
        events: [
          {
            role: "system",
            kind: "permission_request",
            content: detail,
          },
        ],
        touchedFiles: [],
        artifacts: [],
        block: { kind: "permission_request", detail },
        statusHint: "blocked_needs_input",
      };
    }
    if (parseDirective(prompt, "ASK") !== null || /\[NEEDS_DECISION\]/.test(prompt)) {
      const text =
        "[NEEDS_DECISION]\nChoose a palette:\n1. dark-gold\n2. pearl-white\n3. keep current";
      return {
        nativeSessionId: request.nativeSessionId ?? `mock_${request.sessionId}`,
        assistantText: text,
        stderrText: "",
        exitCode: 0,
        events: [{ role: "assistant", kind: "assistant_message", content: text }],
        touchedFiles: [],
        artifacts: [],
        statusHint: "blocked_needs_input",
      };
    }

    const writePath = parseDirective(prompt, "WRITE");
    const touched: string[] = [];
    const artifacts: string[] = [];
    if (writePath) {
      const abs = path.resolve(request.cwd, writePath);
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      fs.writeFileSync(abs, `mock artifact for ${request.sessionId}\n`, "utf8");
      touched.push(writePath);
      artifacts.push(writePath);
    }

    const assistantText = [
      `Mock agent completed turn for ${request.sessionId}.`,
      `agent=${request.agent} model=${request.model ?? "default"} level=${request.reasoningLevel ?? "medium"}`,
      `cwd=${request.cwd}`,
      prompt.slice(0, 400),
    ].join("\n");

    return {
      nativeSessionId: request.nativeSessionId ?? `mock_${request.sessionId}`,
      assistantText,
      stderrText: "",
      exitCode: 0,
      events: [
        { role: "assistant", kind: "assistant_message", content: assistantText },
        ...(writePath
          ? [
              {
                role: "tool" as const,
                kind: "file_change" as const,
                content: `wrote ${writePath}`,
              },
            ]
          : []),
      ],
      touchedFiles: touched,
      artifacts,
    };
  }

  async cancel(session: { pid?: number | null }): Promise<void> {
    if (session.pid) await killProcessTree(session.pid);
  }

  async close(): Promise<void> {
    // Mock adapter has no persistent process.
  }
}
