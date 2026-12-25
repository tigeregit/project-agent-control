import type { AdapterId } from "../core/types.js";
import { AcpxAdapter } from "./acpx-adapter.js";
import type { AgentAdapter } from "./base.js";
import { MockAdapter } from "./mock-adapter.js";
import { ZcodeCliAdapter } from "./zcode-cli-adapter.js";

const adapters: AgentAdapter[] = [new MockAdapter(), new ZcodeCliAdapter(), new AcpxAdapter()];

export function resolveAdapter(agent: string): AgentAdapter {
  const found = adapters.find((adapter) => adapter.supports(agent));
  if (!found) {
    throw new Error(
      `No adapter for agent "${agent}". Supported: mock, zcode, codex, claude, qwen, antigravity, grok-build, dsh.`,
    );
  }
  return found;
}

export function adapterIdForAgent(agent: string): AdapterId {
  if (agent === "mock") return "mock";
  if (agent === "zcode") return "zcode-cli";
  return "acpx";
}
