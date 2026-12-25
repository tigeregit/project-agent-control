# Claw Agent 控制多 Project Agent 技能套件架构与实施计划（Plan）

> **文档路径**：`docs/PLAN.md`  
> **调研核对时间**：2026-12-24（所有开源仓库、协议规范与 CLI 参数均经 2026 年底实时检索与一手文档核对）  
> **适用对象**：以 OpenClaw / Hermes 等计算机与 IM 入口型 Agent（**Claw Agent**）作为上层管家，统一调度多个面向目录的编码/制作型 Agent（**Project Agent**：Codex、Claude Code、Qwen Code、Antigravity、Grok Build、DSH / DeepSeek Harness、ZCode 等）的工程落地。

---

## 1. 定位与核心抽象（Claw Agent vs Project Agent）

### 1.1 两层架构与“管家”价值

在真实业务中，强大的 Project Agent（如 Codex、Claude Code、Antigravity）对非技术用户存在极高的使用门槛：

- **概念门槛**：用户只想说“帮我做一张新品促销海报，后面可能还要改文案”，但 Project Agent 需要先建目录、初始化环境、选模型与权限、写结构化 Prompt、明确交付的是可编辑的工程文件（如 `.psd` + 字体/素材清单）而不是单张 AI 生成图。
- **运维门槛**：项目往往跨多轮、跨工具（例如前期用 Codex 搭 HTML/Playwright 视觉稿与 PSD 编译脚本，中期换 Claude Code 改代码，后期换 Antigravity 调视觉），用户无力追踪每个工具各自的目录、Session ID、运行状态与历史上下文。

因此，本套件将职责清晰拆分为两层，并提供**两个配套 Skill + 一个统一 CLI 控制面（暂定名 `pac`，Project Agent Control）**：

| 层级 | 角色 | 核心职责 | 使用的 Skill / 入口 |
|---|---|---|---|
| **上层（管家）** | **Claw Agent**（OpenClaw / Hermes 等） | 面对人类用户（微信/飞书/桌面）；维护 Project 目录与元数据；决定新建或复用 Project/Session；选型 Agent/Model/Level/Permission；将模糊意图翻译为专业 Prompt；监控阻塞并决定自主拍板还是升级问人；汇总交付物回传用户 | **Skill #1**：`claw-project-control`（纯英文 `SKILL.md`）→ 调用 `pac` CLI |
| **下层（执行者）** | **Project Agent**（Codex / Claude Code / Qwen Code / Antigravity / Grok Build / DSH / ZCode 等） | 专注单一 Project 目录内的实际生产（写代码、生成素材、跑脚本、编译 PSD、自检验收）；当任务涉及该项目过往历史时，按需只读检索本项目的跨工具历史 Session | **Skill #2**：`project-session-reader`（纯英文 `SKILL.md`）→ 调用只读入口 `pac-ro` |

### 1.2 核心设计不变量（Design Invariants）

1. **Project = 目录 + 元数据**：一个 Project 对应磁盘上的一个工作目录（内含 `.pac/project.yaml` 与项目级 `.pac/sessions.sqlite`），并通过全局注册表（`~/.pac/registry.sqlite`）支持跨目录检索与路径迁移追踪。
2. **Session 跨 Project Agent 统一抽象**：`agent`（如 `codex` / `claude` / `antigravity`）只是 **Session 的一个属性**，而不是 Project 的属性。同一个 Project 下可以先后用不同 Project Agent 开多个 Session，且后一个 Session 可以只读检索前一个不同 Agent 的历史记录。
3. **单一控制面原则**：**CLI（`pac` / `pac-ro`）是唯一控制面**；Agent 只通过纯英文 `SKILL.md` 驱动 CLI；若后续提供 WebUI，严格保持**只读**供人类审阅，不绕过 CLI 写状态。
4. **复用优先于重造**：底层协议传输直接复用开源标准 **ACP（Agent Client Protocol）与 `openclaw/acpx`**，只在 ACP 覆盖不到或原生协议明显更稳的场景（如 ZCode CLI、Windows 原生 Codex `app-server`）写极薄的 Adapter。

---

## 2. 开源生态调研与复用决策（2026 年底实查）

### 2.1 主流 Project Agent 接入协议矩阵（2026-12-24 核对）

经逐一核对各项目官方仓库与 `openclaw/acpx` 内置 Agent 注册表，**ACP（Agent Client Protocol）已成为 2026 年底事实上的跨 Project Agent 统一控制协议**（当前稳定为 v1，2026-12-24 已发布 v2 草案，将 `session/load` 统一为带 `replayFrom` 游标的 `session/resume`）。

| Project Agent | 官方仓库 / 来源 | ACP 支持（含 `acpx` 内置 profile） | 原生 Headless / Server 协议 | 会话持久化与恢复 | 模型 / 推理级别 / 权限控制 | Windows & WSL2 适配说明 |
|---|---|---|---|---|---|---|
| **OpenAI Codex** | `openai/codex` | **官方 Adapter + `acpx codex` 内置**<br>（`@agentclientprotocol/codex-acp`） | `codex app-server`（JSON-RPC 2.0 over stdio/ws，`thread/start`, `thread/resume`, `turn/start`）；`codex exec --json` | `~/.codex/sessions/`（JSONL）；`codex resume` / `thread/resume` | `--model` + `reasoning_effort`（`acpx codex set reasoning_effort <val>`）；`approvalPolicy` / `sandbox` | WSL2 全功能；原生 Windows 下 `codex app-server` 比 `acpx` 更稳（避开 Windows ACP 空闲不回收） |
| **Claude Code** | Anthropic 官方 CLI | **官方 Adapter + `acpx claude` 内置**<br>（`@agentclientprotocol/claude-agent-acp`） | `claude -p --output-format stream-json`；Claude Agent SDK | `~/.claude/projects/`（JSONL）；`--resume <id>` / `--session-id` | `--model`、effort 控制、`--permission-mode` / `--allowedTools` | WSL2 推荐；原生 Windows 支持，走 `acpx` 时注意进程回收 |
| **Qwen Code** | `QwenLM/qwen-code` | **原生 ACP + `acpx qwen` 内置**<br>（`qwen --acp`，稳定版已替代 `--experimental-acp`） | `qwen -p "..."`（text/JSON 输出）；Daemon/Serve sessions | `~/.qwen/projects/<sanitized-cwd>/chats/`（JSONL）；`--continue` / `--resume <uuid>` | ACP config options + headless flags；注意 `acpx --no-fs qwen` 可切回原生文件读写 | 跨平台 Node/CLI，WSL2 与 Windows 均可 |
| **Antigravity** | Google Antigravity CLI | **原生 ACP + `acpx antigravity` 内置**<br>（`agy acp` 或官方 ACP Registry 的 `agy_acp_server.exe` / `.par`） | 推荐直接走 ACP stdio（`acpx` 不包装 `agy --print`） | 由 ACP runtime 管理；支持 `session/new` / `session/resume` | ACP 权限回调与模型配置；Linux 需配 `ANTIGRAVITY_HARNESS_PATH` | Windows 提供 `agy_acp_server.exe`，Linux/macOS 提供 `.par` |
| **Grok Build** | `xai-org/grok-build`（Rust） | **原生 ACP + `acpx grok-build` 内置**<br>（`grok agent stdio`） | `grok -p "..."`（支持 `--max-turns`，无交互审批） | 本地会话存储 + ACP 会话管理 | 支持 `cached_token` 或 `XAI_API_KEY`；ACP 权限与模型参数 | 发布 macOS / Linux / Windows 预编译二进制 |
| **DSH（DeepSeek Harness）** | `deepseek-ai/deepseek-harness` | **原生 ACP + `acpx deepseek-harness` 内置**<br>（`dsh --profile acp`） | `dsh --profile headless "job"`；`dsh --profile sdk`（JSON-RPC） | 插件化会话存储（Cordis 架构） | 供应商路由与默认模型在 `@deepseek-ai/dsh-acp` 中配置 | Node.js（`npx @deepseek-ai/dsh`），跨平台 |
| **ZCode** | `zai-org/ZCode`（智谱 / Z.ai 开源） | **暂未内置于 `acpx`**（未见公开 ACP stdio 入口） | **原生 Headless CLI**：`zcode --prompt "..." --resume <sessionId> --cwd <path> --mode <mode> --json`；另有 `app-server` | JSON 输出返回 `sessionId`，支持 `--resume <id>` / `--continue`（`ZCODE_STORAGE_DIR` + 独立 `runHome`） | `--mode`（如 `yolo`）、工具过滤与 workspace trust hooks | Node.js bundle / 可选 SEA；需写薄 CLI Adapter |
| **OpenCode**（参考） | SST OpenCode | **原生 ACP + `acpx opencode` 内置**（`opencode acp`） | `opencode run` | `~/.local/share/opencode/` | ACP 标准模式与模型切换 | 跨平台 |
| **Gemini CLI**（参考） | `google-gemini/gemini-cli` | **原生 ACP + `acpx gemini` 内置** | `gemini -p` | 本地会话 + ACP resume（PR #18043） | ACP 标准权限与模型参数 | 跨平台 |

> **关键发现**：用户点名的 7 个目标工具中，**6 个（Codex、Claude Code、Qwen Code、Antigravity、Grok Build、DeepSeek Harness）已被 `openclaw/acpx` 原生内置支持**，仅 **ZCode** 需要一个轻量的 CLI JSON Adapter。

### 2.2 可复用开源项目评估表

#### A. 编排与统一协议层

| 项目 | GitHub 链接 | 许可 / 形态 | 优势 | 局限 | 复用决策 |
|---|---|---|---|---|---|
| **acpx** | `https://github.com/openclaw/acpx` | MIT / Node.js CLI（`>=22.13`） | 专为 Agent-to-Agent 设计的无头 ACP 客户端；内置 20+ Agent；支持持久化命名会话（`-s`）、`--no-wait` 队列异步提交、`--format json` 机器可读流、`set model` / `set reasoning_effort`、`--approve-all` / `--approve-reads` / `--deny-all`；支持 `.acpxrc.json` 自定义 Agent | 仍处 pre-1.0 接口演进期；**原生 Windows 上空闲进程不自动回收且孤儿进程清理未完成**；不包含跨目录 Project 管理与 Claw 级 Prompt 翻译经验 | **直接集成作为主传输层**（锁定版本号） |
| **Vibe Kanban** | `https://github.com/BloopAI/vibe-kanban` | 开源 / Rust+Web 看板 | 支持 10+ 编码 Agent、Git worktree 隔离、任务卡片化执行 | 重度绑定 Web 看板 UI 与工作流，不适合作为 Claw Agent 的轻量 CLI 控制面 | **仅借鉴**其 Agent 能力探测与 worktree 思路，不直接引入 |
| **Agent Deck** | `https://github.com/claude-world/agent-deck` | 开源 / Web 指挥台 | 任务拆解、DAG 编排、实时流式输出 | Web-first 架构，违反本项目“CLI 唯一控制面”原则 | **不引入** |
| **dsh-agent-hub** | `https://github.com/ChazY11/dsh-agent-hub` | 开源 / DSH 插件 | Brain/Hands 架构（规划+并行 worktree 执行+验证） | 绑定 DeepSeek Harness 生态 | **借鉴** Brain/Hands 职责边界 |

#### B. 跨 Agent 会话索引与只读检索层

| 项目 | GitHub 链接 | 许可 / 形态 | 优势 | 局限 | 复用决策 |
|---|---|---|---|---|---|
| **cass**（`coding_agent_session_search`） | `https://github.com/Dicklesworthstone/coding_agent_session_search` | **MIT + OpenAI/Anthropic Rider**（非标准附加条款）/ Rust 二进制（alpha） | 覆盖 **30+ 种** 编码 Agent（几乎囊括 Codex/Claude/Qwen/Antigravity/Grok Build/DSH/ZCode 全家桶）；自带 `--robot` / `--json`、`--workspace <dir>` 过滤、`--max-tokens` 预算控制与混合检索 | 许可证带 Rider 条款且为 alpha；默认索引**全机全局**历史，直接暴露给 Project Agent 存在跨项目越权风险 | **可选二级同步器**（仅由宿主机 `pac session sync-native` 显式按 `--workspace` 拉取手工跑过的原生会话，绝不直接暴露给 Project Agent） |
| **cc-session-index**（`ccsi`） | `https://github.com/GGGODLIN/cc-session-index` | 开源 / 单文件零依赖 Python | **核心亮点**：使用 SQLite FTS5 **`tokenize='trigram'`**，原生支持**中文/日文/韩文子串检索**（SQLite 默认 `unicode61` 无法分词匹配中文）；输出标准化事件流 | 仅原生解析 Claude Code / Codex / Pi | **强烈借鉴/复用其 SQLite FTS5 `trigram` schema 与事件规范化模式** |
| **aii** | `https://github.com/ericmason/aii` | MIT / 单静态 Go 二进制 | 零 cgo 纯 Go SQLite FTS5，提供 CLI/TUI/Web/MCP | 覆盖 Agent 数少于 `cass`，且全局索引为主 | **参考**其 CLI 输出格式 |
| **agent-sessions** | `https://github.com/ovachiever/agent-sessions` | 开源 / Python Textual TUI + CLI | 多工具归档、标签、笔记、恢复命令生成 | 偏人类 TUI 浏览 | **参考**其会话摘要与 tag 设计 |

### 2.3 推荐技术栈与架构总图

**推荐方案：薄胶水 CLI（`pac`，TypeScript / Node.js 22+ 与 `acpx` 同运行时零额外依赖） + `acpx` 主传输层 + 原生 Adapter 补齐（Codex `app-server` / ZCode CLI） + 项目级 SQLite FTS5（`trigram`）双源索引 + 两个纯英文 SKILL 包。**

```mermaid
flowchart TB
    User["人类用户（微信 / 飞书 / 桌面）"]
    Claw["Claw Agent（OpenClaw / Hermes）"]
    Skill1["Skill #1: claw-project-control<br/>(项目/会话管理 + 选型 + Prompt 翻译 + 升级规则)"]
    CLI["统一控制面 CLI: pac<br/>(Project / Session / Status / Escalation)"]
    Reg[("全局注册表<br/>~/.pac/registry.sqlite")]

    subgraph Adapters["Adapter 传输层"]
        ACPX["主 Adapter: acpx<br/>(Codex / Claude / Qwen / Antigravity / Grok Build / DSH / OpenCode / Gemini)"]
        CodexSrv["可选原生 Adapter:<br/>codex app-server<br/>(Windows 稳态 / 细粒度审批)"]
        ZCodeCLI["CLI JSON Adapter:<br/>zcode --prompt --json<br/>(及其他非 ACP 工具兜底)"]
    end

    subgraph ProjectDir["目标 Project 目录: <project_root>/"]
        Files["项目产物与代码<br/>(src/, assets/, output/*.psd, ...)"]
        Manifest[".pac/project.yaml"]
        ProjDB[("项目级会话库<br/>.pac/sessions.sqlite<br/>(标准化事件流 + FTS5 trigram + 摘要)")]
        Skill2["Skill #2: project-session-reader<br/>(.agents/skills/ 注入到各 Agent)"]
    end

    PA["Project Agent Session<br/>(在 <project_root> 内执行)"]
    ROCLI["严格只读入口: pac-ro<br/>(强校验 realpath == project_root)"]
    Sync["可选同步器: pac session sync-native<br/>(按 cwd 过滤导入手工运行的原生会话)"]

    User <--> Claw
    Claw --> Skill1 --> CLI
    CLI <--> Reg
    CLI --> Adapters
    Adapters <-->|"JSON-RPC / JSONL 事件流"| PA
    Adapters -->|"实时落盘标准化事件"| ProjDB
    CLI <--> Manifest
    PA <--> Files
    PA --> Skill2 --> ROCLI -->|"仅限本目录只读 list/search/read"| ProjDB
    Sync -.->|"可选：cass --workspace 或原生 JSONL 解析"| ProjDB
```

---

## 3. 能力一：Project 管理规范

### 3.1 CLI 命令面与语义

所有命令均支持 `--json` 输出供 Claw Agent 稳定解析，默认人类可读表格输出。

| 命令 | 语义与关键参数 | 安全护栏与细节 |
|---|---|---|
| `pac project create <slug>` | 创建新项目目录并初始化 `.pac/project.yaml`、`.pac/sessions.sqlite`、自动注入 Skill #2；支持 `--path <dir>`、`--title <name>`、`--domain <coding\|design\|research\|ops>`、`--tags a,b`、`--git-init` | 若目标目录已存在但未初始化，需加 `--adopt` 纳管而非覆盖；自动生成不可变 `project_id`（ULID/UUID） |
| `pac project list` | 列出已知项目；支持 `--status active\|archived`、`--tag <t>`、`--sort recent\|name`、`--limit N` | 同时校验磁盘路径是否存活，缺失路径标为 `missing`（提示可 `rebind`） |
| `pac project search <query>` | 按项目名、slug、描述、标签、最近会话标题/摘要模糊搜索 | 方便 Claw Agent 在用户说“改一下上周那个精华海报”时快速定位历史 Project |
| `pac project inspect <id\|slug>` | 查看项目详情、目录路径、活跃/阻塞 Session 数、近期交付物清单、默认 Agent 偏好 | 返回紧凑 JSON，避免浪费 Claw 上下文 |
| `pac project move <id\|slug> <new_path>` / `rename <id\|slug> --slug <s2> --title <t2>` | 移动物理目录或重命名元数据 | **路径迁移一致性**：先检查是否有 `running` Session（有则拒绝或要求 `--stop-sessions`）；移动后同步更新 `~/.pac/registry.sqlite`、`.pac/project.yaml`，并记录 `previous_paths` 以便追溯 |
| `pac project archive <id\|slug>` | 归档项目：关闭所有活跃 Session，标记状态为 `archived`，不再出现在默认 `list` 中 | 可逆操作，保留目录与历史会话供随时只读检索 |
| `pac project delete <id\|slug>` | **软删除（默认）**：停止活跃 Session，将项目移入 `~/.pac/trash/<timestamp>-<slug>/` 并记录恢复元数据 | **绝不默认 `rm -rf`**；物理彻底删除必须显式 `--purge --confirm <slug>`，且在 Skill #1 中规定**必须先获人类用户明确批准** |

### 3.2 目录结构与 Manifest Schema

每个受管 Project 目录内部仅占用隐藏目录 `.pac/`（可选择加入 `.gitignore` 或仅忽略 `sessions.sqlite*`）：

```text
<project_root>/
├── .pac/
│   ├── project.yaml          # 项目元信息（人类可读，可入 Git）
│   ├── sessions.sqlite       # 本项目跨 Agent 标准化会话与 FTS5 trigram 索引
│   └── artifacts.json        # 关键交付物索引（路径、类型、产出 session_id、校验状态）
├── .agents/
│   └── skills/
│       └── project-session-reader/
│           └── SKILL.md      # Skill #2（按需软链到 .claude/skills 等）
└── <实际业务目录：src/, assets/, previews/, deliverables/...>
```

`.pac/project.yaml` 示例：

```yaml
schema_version: 1
project_id: "01JQX7K8M2N4P6R8S0T2V4W6X8"
slug: "double11-serum-poster"
title: "Double 11 Skincare Serum Promotional Poster"
domain: "design"
status: "active"
created_at: "2026-12-24T10:00:00Z"
updated_at: "2026-12-24T14:30:00Z"
tags: ["poster", "psd", "skincare", "client-a"]
defaults:
  agent: "codex"
  model: "gpt-5.4"
  reasoning_level: "high"
  permission_profile: "workspace-write"
notes: "Deliverables must include editable PSD and Playwright-verified PNG preview."
```

---

## 4. 能力二：跨 Agent 的 Session 管理规范

### 4.1 统一 Session 数据模型

```yaml
session_id: "sess_01JQX8A1..."          # pac 全局唯一逻辑 ID
project_id: "01JQX7K8M2..."             # 所属项目 ID
title: "v1 layout + PSD compiler script"
agent: "codex"                          # codex | claude | qwen | antigravity | grok-build | dsh | zcode | opencode | gemini
adapter: "acpx"                         # acpx | codex-app-server | zcode-cli
model: "gpt-5.4"
reasoning_level: "high"                 # low | medium | high | xhigh (映射到各 Agent 原生参数)
permission_profile: "workspace-write"   # read-only | workspace-write | full-auto | ask-on-risk
native_session_id: "..."                # 底层 Agent/acpx 原生会话 ID
acpx_scope_key: "codex|/abs/path|sess_01JQX8A1"
parent_session_id: null                 # 若为跨 Agent 接力或分支，指向参考的父 Session
referenced_sessions: ["sess_01JQX7..."] # Prompt 中显式引用过哪些历史 Session
status: "blocked_needs_input"           # 见状态机
block_reason:
  kind: "permission_request"            # permission_request | clarifying_question | auth_error | quota_exceeded
  detail: "Agent requested shell command: npm install playwright"
  pending_request_id: "req_42"
summary: "Built 3 HTML poster variants; waiting approval to install Playwright for screenshot check."
touched_files: ["previews/v1.html", "scripts/build_psd.py"]
artifacts: ["deliverables/poster_v1.psd", "previews/v1.png"]
created_at: "2026-12-24T10:05:00Z"
last_active_at: "2026-12-24T10:18:00Z"
```

### 4.2 显式 Session 状态机与阻塞检测

```mermaid
stateDiagram-v2
    [*] --> created: pac session create
    created --> running: pac session send
    running --> idle: end_turn (等待下一轮指令)
    running --> blocked_needs_input: 权限请求 / 澄清提问 / 需外部授权
    running --> completed: 达成验收并显式标记完成
    running --> failed: 进程崩溃 / 超时 / 配额耗尽
    running --> canceled: pac session cancel
    blocked_needs_input --> running: Claw 审批/回答后恢复
    blocked_needs_input --> canceled: pac session cancel
    idle --> running: pac session send (继续对话)
    idle --> completed: pac session close --complete
    failed --> running: pac session send (重试/切备用模型)
```

**跨协议准确判定 `running` / `blocked_needs_input` / `idle` / `failed` 的机制**：

1. **ACP / `acpx` Adapter**：
   - 监听 `acpx --format json` 的结构化事件流：收到 `[done] end_turn` 且退出码 0 → `idle`。
   - **阻塞检测**：当 `acpx` 配置 `nonInteractivePermissions: "fail"`（或通过 `pac` 嵌入的 ACP 客户端回调拦截 `session/request_permission`）时，一旦 Agent 触发超出当前 `permission_profile` 的操作，Adapter 立即捕获精确的请求载荷（工具名、命令/路径），将 Session 状态置为 `blocked_needs_input` 并写入 `block_reason`，而不是卡死在 TTY 提示符上。
   - 若 Agent 正常 `end_turn` 但输出中包含待确认问题（通过结构化协议约定：在 Prompt 尾要求 Agent 若需决策必须输出 `[NEEDS_DECISION]` 块，辅以启发式检测），`pac` 亦标记为 `blocked_needs_input (clarifying_question)`。
2. **原生 Codex `app-server` Adapter**：
   - 直接订阅 JSON-RPC 服务端推送的审批请求事件与 `turn/completed` 事件，精确区分审批阻塞、正常结束与异常中止。
3. **Headless CLI Adapter（如 ZCode）**：
   - 解析 `--json` 输出与退出码；记录子进程 PID + 心跳时间戳；超过 `--timeout` 无输出则判定卡死转 `failed` 并清理进程树。

### 4.3 Session CLI 命令面

| 命令 | 说明 |
|---|---|
| `pac session create <project> --agent <a> [--model <m>] [--level <l>] [--perm <p>] [--title <t>] [--ref <sess_id,...>]` | 在指定 Project 下新建逻辑 Session（预绑定命名 `acpx` scope 或分配元数据） |
| `pac session send <session_id> (--prompt "..." \| --file ./prompt.md) [--async]` | 发送一轮指令；`--async` 立即返回 `run_id`（**微信通道防 1.5–2 分钟 `context_token` 超时必备**），结果通过轮询或回调取回 |
| `pac session status <session_id> [--json]` | 返回精确状态（`running`/`idle`/`blocked_needs_input`/`completed`/`failed`）、最近一条工具动作、耗时、阻塞原因 |
| `pac session wait <session_id> [--timeout 120s]` | 阻塞等待状态离开 `running`，并返回结构化结果摘要 |
| `pac session approve <session_id> --allow\|--deny [--note "..."]` | 响应 `blocked_needs_input` 的权限/决策请求并继续执行 |
| `pac session list [project] [--agent <a>] [--status <s>]` | 列出项目下（或全局）跨 Agent 的全部 Session |
| `pac session rename <session_id> --title "..."` | 重命名会话，便于后续检索与人类审阅 |
| `pac session cancel <session_id>` | 中断正在执行的回合（调用 `acpx cancel` / JSON-RPC cancel / 杀进程组） |
| `pac session close <session_id> [--complete]` | **显式关闭底层常驻进程**（调用 `acpx sessions close`），保留历史记录与摘要（**Windows 防 ACP 进程爆炸核心操作**） |
| `pac session delete <session_id>` | 软删除/归档单条会话记录（需确认） |

### 4.4 Agent / Model / Level / Permission 选型矩阵

Claw Agent 按任务特征选择组合（可在 `~/.pac/routing.yaml` 自定义覆盖）：

| 任务场景 | 推荐 Agent | Model & Reasoning Level | Permission Profile | 理由 |
|---|---|---|---|---|
| 复杂架构设计 / 跨文件重构 / 平面设计脚本+PSD编译 | `codex` 或 `claude` | 旗舰模型 + `high` / `xhigh` | `workspace-write` | 推理深度与工具链稳定性最高 |
| 视觉稿/前端页面迭代 / 多模态看图审校 | `antigravity` 或 `codex` | 多模态旗舰 + `medium`/`high` | `workspace-write` | 擅长视觉审美与页面还原 |
| 快速只读调研 / 代码库走读 / 需求分析 | `claude` / `qwen` / `grok-build` | 中档快速模型 + `low`/`medium` | `read-only` | 成本低、零破坏风险 |
| 批量文档处理 / 国内直连低成本执行 | `qwen` / `dsh` / `zcode` | 国产主力模型 + `medium` | `workspace-write` | 国内网络稳、配额友好 |
| 高风险操作（系统级安装、网络外发、删文件） | 任意 | 按任务定 | `ask-on-risk`（绝不自动 `full-auto`） | 触发 `blocked_needs_input` 交由 Claw 判定 |

### 4.5 人机交互升级决策规则（Claw 自主拍板 vs 必须问人）

当 Project Agent 进入 `blocked_needs_input` 时，Claw Agent 按以下硬规则分级处理：

| 类别 | Claw Agent 可自主决定（不打扰用户） | **必须升级请示人类用户** |
|---|---|---|
| **文件与目录** | 在当前 Project 目录内创建/修改源码、中间预览图、临时脚本 | 删除项目外文件、物理删除 Project（`--purge`）、覆写用户提供的原始素材 |
| **依赖与命令** | 在项目内跑只读检查、测试、Playwright 截图、安装项目局部 dev 依赖（可逆） | 修改系统全局环境、需要管理员提权（UAC/sudo）、执行来源不明的远程脚本 |
| **需求与审美** | 技术实现细节（用哪个 Python 库写 PSD、CSS 怎么排版、报错如何修复） | **改变核心交付物或审美方向**（如更换主视觉风格、删减客户要求文案、尺寸/出血规格不明） |
| **外部可见与付费** | 无 | 发送邮件/微信/飞书给第三方、git push 到公开仓库、产生额外 API/素材付费、切换高成本模型池 |

### 4.6 Windows / WSL2 进程与生命周期治理

结合已核实的 OpenClaw / `acpx` Windows 限制（原生 Windows 上 ACP 空闲进程不会自动回收、且启动期孤儿进程收割器尚未实现进程树清理）：

1. **首选部署模式（强烈推荐）**：OpenClaw Gateway + `pac` + `acpx` + 所有 Linux 可跑的 Project Agent 全部运行在 **WSL2（Linux）** 中，天然获得 15 分钟空闲进程回收、Unix 进程组完整清理与无 PowerShell 安全拦截；需要调用原生 Windows 桌面软件（如 Photoshop 编译最终 PSD）时，通过 WSL2 直接调用 Windows 侧极简编译桥接脚本或本地 HTTP micro-helper。
2. **原生 Windows 兜底治理（若必须纯 Windows 运行）**：
   - **状态与进程解耦**：长上下文保存在 `.pac/sessions.sqlite`，**绝不依赖常驻 ACP 进程保存任务状态**。
   - **强制收尾关进程**：`pac session send` 默认支持 `--auto-close-after 300s`；任务进入 `completed` 或长时间 `idle` 时由 `pac` 自动执行 `acpx sessions close` 释放进程。
   - **Codex 走原生 `codex app-server`**：减少 `acpx` 在 Windows 上维护的进程树数量。
   - **硬并发上限 + 定时清场**：`pac` 全局限制活跃并发进程数（默认 `max_live_processes: 4`），超出时按 LRU 自动 `close` 最老的 `idle` 会话；配合凌晨定时清理任务。

---

## 5. 能力三：Claw Agent 操作经验（Skill #1 内置 Playbook）

### 5.1 Project 生命周期决策树

- **何时新建 Project**：
  - 用户提出全新的独立目标/客户/交付物（与现有项目无共同代码库或素材资产）。
  - 现有项目已 `archived` 且新需求属于全新一期独立项目（若需参考旧资产，新建项目后显式拷贝参考文件，而非污染旧目录）。
- **何时复用 Project**：
  - 用户要求对既有交付物做**二次修改、迭代版本（v1→v2）、修 Bug、补文案、换配色**。
  - 执行前先跑 `pac project search`，用最近修改时间 + 标签 + 摘要确认命中；若存在两个高度相似项目，**向用户确认选哪一个**再动手。
- **何时整理 / 归档 / 删除 Project**：
  - **整理**：项目目录杂乱时，派一个短 Session 整理为 `assets/`、`src/`、`previews/`、`deliverables/` 并更新 `.pac/artifacts.json`。
  - **归档**：用户确认已交付且 14 天内无修改计划 → `pac project archive`。
  - **删除**：仅在用户明确说“删掉这个废稿项目”时执行默认软删除；彻底物理删除必须二次确认。

### 5.2 Session 生命周期决策树（含跨 Agent 接力）

| 场景 | 推荐动作 | 原因 |
|---|---|---|
| 同一任务的连续微调（如“标题字号放大 10%、主色偏暖一点”），且原 Session 上下文未臃肿（< 15 轮） | **复用（`pac session send`）** | 保留完整短期工作记忆，修改最快 |
| 原 Session 已跑偏、上下文过长导致降智、或要做**独立子模块/二期大改** | **新建 Session + 挂载历史引用（`--ref <old_sess_id>`）** | 避免上下文污染；新 Session 用 Skill #2 按需检索旧 Session 的关键决策与文件路径 |
| 需要**切换不同的 Project Agent**（例如用 Codex 写完 PSD 编译脚本，换 Antigravity 优化排版视觉，或主模型配额耗尽切备用 Agent） | **新建 Session（指定新 `--agent`）+ `--ref <old_sess_id>`** | Agent 是 Session 属性，天然支持无缝跨工具接力，且新 Agent 可读旧 Agent 的标准化历史 |
| 仅想查证旧会话里某项参数/决策 | **直接读（`pac-ro search/read`）**，不唤醒旧进程 | 零 Token/进程唤醒开销 |
| 探索性废稿会话或失败死循环会话 | **关闭并软删除（`close` + `delete`）**，保留失败教训到项目摘要 | 防止后续 Session 检索到错误上下文 |

### 5.3 用户意图 → Project Agent 专业 Prompt 翻译框架（4 段式）

Claw Agent 绝不把用户的口语原话直接转发给 Project Agent，而是通过固定 4 段式模板将其收敛为**目标明确、边界清晰、自由度受控、可验收**的执行指令：

1. **Role & Deliverable Contract（角色与交付契约）**
   - 明确身份与最终产物格式（例如：“你不是单纯生成一张图片，而是完成一个平面设计工程，最终必须交付可分层的 `deliverables/poster_v1.psd` 与 `previews/poster_v1.png`”）。
2. **Workspace Context & Historical Pointers（目录上下文与历史指针）**
   - 给出当前 Project 目录结构、用户上传素材的绝对/相对路径；若涉及过往工作，**只给历史 `session_id` + 一句话关联说明**，指示其使用 `project-session-reader` Skill 按需 `search/read`，严禁把几万字历史直接塞进 Prompt。
3. **Explicit Constraints & Degrees of Freedom（硬约束与自由度分级）**
   - **不可妥协的硬约束**（尺寸、分辨率/DPI、文案一字不差、品牌色值、禁止修改的文件）。
   - **允许自主发挥的空间**（构图层次、辅助装饰元素、脚本内部实现）。
   - **阻塞协议**：遇到需要人类拍板的审美/需求歧义时，停止猜测并输出 `[NEEDS_DECISION]` + 2–3 个具体选项。
4. **Verification & Acceptance Evidence（自检与验收证据）**
   - 要求 Project Agent 在结束前执行真实校验（如 Playwright 渲染截图自查文字不遮挡、Python 检查 PSD 图层数与文本图层可编辑性），并在最终回复中给出产出文件路径与校验结果。

### 5.4 端到端实战示例（非专业平面设计场景）

- **人类用户在微信私聊发来**：
  > “帮我做一张双十一新品护肤精华的海报，要高级感、暗金配色，主标题叫‘焕亮新生’，副标题‘双十一限时礼遇 买一赠正装’，竖版手机海报，明天老板可能还要改文案和配色。”
- **Claw Agent 的管家动作**：
  1. **秒回确认接单**（规避微信 iLink 1.5–2 分钟超时坑），告知正在建项目并出初稿预览。
  2. 执行 `pac project search "护肤精华"` → 未命中 → `pac project create double11-serum-poster --domain design --tags poster,psd,skincare`。
  3. 选型：`agent=codex, model=gpt-5.4, level=high, perm=workspace-write`，执行 `pac session create`。
  4. **翻译为结构化 Prompt** 并以 `pac session send --async` 派发：
     ```text
     [Role & Deliverable Contract]
     Act as a senior graphic design engineer. This is a layered design project, NOT a one-off flat image generation.
     Final deliverables in this project directory:
     1. previews/poster_v1.png (1080x1920 px, 9:16 mobile vertical poster)
     2. deliverables/poster_v1.psd (editable layered PSD: separate background, product visual, title text, subtitle text, and CTA badge layers so copy and color palette can be revised tomorrow)
     3. deliverables/manifest.json (fonts used, hex color tokens, layer list)

     [Workspace Context]
     Working directory: <project_root>
     Directory convention: assets/ (raw visuals), src/ (HTML/CSS/SVG & PSD builder scripts), previews/, deliverables/.

     [Constraints & Degrees of Freedom]
     - Hard constraints:
       * Exact Chinese copy: Title "焕亮新生", Subtitle "双十一限时礼遇 买一赠正装". Do not alter a single character.
       * Aesthetic: luxury skincare, dark-gold palette (e.g., obsidian #0F0F12 + champagne gold #D4AF37), clean hierarchy, high contrast.
       * Text layers in the PSD must remain editable/isolated, never flattened into the background.
     - Freedom: layout composition, subtle lighting/glow motifs, choice of open-source serif/sans CJK font available on the machine.
     - Escalation: if no suitable product hero image exists and you must generate a placeholder bottle visual, proceed with a clearly labeled placeholder layer and note it in the final summary (do not block).

     [Verification & Acceptance]
     1. Render the HTML/SVG draft via Playwright at 1080x1920 to previews/poster_v1.png and inspect for clipping, overlap, or unreadable text.
     2. Build deliverables/poster_v1.psd and run a verification script confirming layer count >= 5 and non-empty dimensions.
     3. Report exact file paths, font/color tokens, and verification output.
     ```
  5. 任务完成后，Claw Agent 收到通知，把 `previews/poster_v1.png` 发回微信/飞书，并简洁汇报：“初稿预览已出，已生成可分层修改的 `poster_v1.psd`（文案和暗金配色均已独立图层，明天可直接改）。如需调整版式或替换产品实拍图，直接回复即可。”
  6. **次日老板说“把配色换成珍珠白，副标题改成‘双十一礼遇 限时直降’”**：Claw Agent `pac project search` 命中原项目，若原 Session 仍轻便则 `send` 续跑；若已换工具（如切 `antigravity`）则新建 Session 并传 `--ref <v1_session_id>`，新 Agent 自动通过 Skill #2 查到昨天用的字体、色值 token 与 PSD 脚本路径，精准完成 v2 迭代。

---

## 6. 能力四：附带只读 Skill（Skill #2，给 Project Agent 使用）

### 6.1 严格的“项目级只读”安全边界

Skill #2（`project-session-reader`）运行在 Project Agent 内部，必须贯彻最小权限原则：

1. **独立只读二进制/入口 `pac-ro`**：代码层面只注册 `list`、`search`、`read` 三个只读子命令，SQLite 连接强制使用 `mode=ro`（只读打开），物理杜绝任何写、删、改、派发能力。
2. **目录强绑定（No Cross-Project Leakage）**：`pac-ro` 启动时从当前工作目录向上查找最近的 `.pac/project.yaml`（校验 `realpath` 边界，禁止通过 `--project` 或 `../` 跳出当前项目），**只能读取当前项目的 `.pac/sessions.sqlite`**，绝不触碰 `~/.pac/registry.sqlite` 或其他项目目录。
3. **脱敏存储**：事件落盘前对常见 API Key / Token / 环境变量密钥做正则脱敏，避免历史会话成为凭据泄露面。

### 6.2 渐进式披露检索 API（Progressive Disclosure）

为彻底避免“把历史上下文全量塞进新 Session 撑爆窗口”，`pac-ro` 强制三层渐进式检索：

| 层级 | 命令 | 返回内容 | 默认 Token/字符预算 |
|---|---|---|---|
| **L1：目录概览** | `pac-ro list [--agent <a>] [--limit 20] [--json]` | `session_id`、`agent`、`title`、`status`、一句话 `summary`、`touched_files`、时间 | ~50–80 tokens/条 |
| **L2：精准定位** | `pac-ro search "<query>" [--session <id>] [--role user\|assistant\|tool] [--limit 8] [--json]` | 基于 SQLite FTS5 **`trigram`**（原生支持中英文子串）+ BM25 排序，返回命中片段（前后 120 字窗口）+ `session_id` + `turn_index` | 总输出硬上限默认 2,000 tokens（`--max-chars` 可调） |
| **L3：按段精读** | `pac-ro read <session_id> (--summary \| --turns 4:8 \| --artifacts) [--max-chars 6000]` | 仅读取指定摘要、指定回合区间或交付物清单；默认折叠冗长的工具原始输出（`--include-tool-output` 显式展开） | 硬上限 6,000 字符，超长返回分页游标 |

### 6.3 跨 Agent 历史统一机制（双源架构）

1. **主数据源（实时、零格式差异）**：所有经 `pac` 调度的 Session（无论底层是 `acpx`、`codex app-server` 还是 `zcode` CLI），其标准化事件（`user_prompt`, `assistant_message`, `tool_call`, `tool_result`, `file_change`, `final_summary`）均实时写入当前项目的 `.pac/sessions.sqlite`。
2. **副数据源（可选补录手工会话）**：若用户在终端里直接手工跑了 `codex` / `claude` / `qwen` / `zcode`，可执行 `pac session sync-native <project>`：
   - 方式 A（内置轻量解析器）：借鉴 `cc-session-index`，解析 `~/.codex/sessions/`、`~/.claude/projects/`、`~/.qwen/projects/` 中 `cwd` 严格匹配当前项目的 JSONL。
   - 方式 B（可选外部引擎）：若本机安装了 `cass`，调用 `cass sessions --workspace <project_root> --json` 按当前目录过滤导入（注意向用户明确 `cass` 的非标准开源许可 Rider，设为纯可选插件）。

### 6.4 Skill #2 向各 Project Agent 的自动注入策略

执行 `pac project create` 或 `pac project sync-skills` 时，只写入通用标准路径的纯英文 `SKILL.md`：

- **项目级路径**：`<project_root>/.agents/skills/project-session-reader/SKILL.md`（Codex、Qwen Code、OpenCode、Grok Build、Claude Code 等均可从此处发现）
- **可选全局路径（必须用户明确同意）**：`~/.agents/skills/project-session-reader/SKILL.md`。安装本 Skill 套件时询问用户；未回答或拒绝则不写入 home 目录。全局已安装时，新建项目默认不再重复注入项目级 `.agents/`。
- 同时在项目根目录 `AGENTS.md` / `CLAUDE.md` 中追加 3 行只读指引（“当 Prompt 引用历史 `session_id` 时，调用 `pac-ro` 检索，不要凭空猜测历史决策”）。
- 不再向项目内的 `.claude/`、`.codex/`、`.qwen/` 复制 reader。`pac project remove-skills` 仍会清理旧版本留下的这些 `project-session-reader` 子目录。

---

## 7. 目录结构、Skill 包设计与分阶段实施路线图

### 7.1 仓库目录布局（`/workspace/project-agent-control/`）

```text
project-agent-control/
├── docs/PLAN.md                               # 本规划文档
├── package.json                               # Node.js >=22.13, TypeScript, better-sqlite3 / node:sqlite
├── tsconfig.json
├── src/
│   ├── cli/
│   │   ├── pac.ts                             # Claw Agent 控制面 CLI 入口
│   │   └── pac-ro.ts                          # Project Agent 专用只读 CLI 入口
│   ├── core/
│   │   ├── project-store.ts                   # 全局 registry.sqlite + .pac/project.yaml 管理
│   │   ├── session-store.ts                   # 项目级 .pac/sessions.sqlite + FTS5 trigram
│   │   ├── state-machine.ts                   # 统一会话状态机与阻塞判定
│   │   └── sanitizer.ts                       # 密钥脱敏与输出截断
│   ├── adapters/
│   │   ├── base.ts                            # AgentAdapter 统一接口
│   │   ├── acpx-adapter.ts                    # 主适配器：封装 openclaw/acpx
│   │   ├── codex-appserver-adapter.ts         # 原生 Codex JSON-RPC 适配器（Windows 稳态）
│   │   └── zcode-cli-adapter.ts               # ZCode headless JSON CLI 适配器
│   └── sync/
│       └── native-importer.ts                 # 可选手工会话导入（JSONL / cass --workspace）
├── skills/
│   ├── claw-project-control/
│   │   ├── SKILL.md                           # Skill #1（纯英文，给 Claw Agent）
│   │   └── references/
│   │       ├── prompt-templates.md            # 分领域 Prompt 翻译模板（coding/design/research）
│   │       ├── routing-matrix.md              # Agent/Model/Level/Permission 选型表
│   │       └── escalation-policy.md           # 人机交互升级规则
│   └── project-session-reader/
│       └── SKILL.md                           # Skill #2（纯英文，给 Project Agent）
└── tests/
    ├── project-lifecycle.test.ts
    ├── session-state-machine.test.ts
    ├── fts5-cjk-search.test.ts
    └── ro-boundary-security.test.ts
```

### 7.2 两个纯英文 `SKILL.md` 结构大纲

#### Skill #1：`skills/claw-project-control/SKILL.md`（Outline）
```markdown
---
name: claw-project-control
description: Manage directory-scoped projects and orchestrate multiple Project Agents (Codex, Claude Code, Qwen Code, Antigravity, Grok Build, DSH, ZCode) via the `pac` CLI. Use when acting as a Claw Agent concierge for end users.
---
# Claw Project Control

## 1. Core Mental Model
- Project = managed directory + `.pac/` metadata.
- Session = cross-agent logical conversation; `agent` is a session attribute.
- Always act as a concierge: shield non-technical users from directories, CLI flags, and agent quirks.

## 2. Project Lifecycle Playbook
- Search before create (`pac project search`).
- Create vs. Reuse vs. Archive vs. Soft-Delete decision rules.
- Never run `--purge` without explicit human confirmation.

## 3. Session Lifecycle & Routing Playbook
- Resume vs. New Session with `--ref <old_session_id>` (especially when switching agents or avoiding context bloat).
- Consult `references/routing-matrix.md` for Agent / Model / Reasoning Level / Permission Profile selection.
- Always use `--async` on IM channels with short reply timeouts (e.g., WeChat iLink), send an immediate acknowledgment, then poll/wait.
- Close idle sessions (`pac session close`) after delivery to prevent process leaks on Windows.

## 4. Intent-to-Prompt Translation Protocol
- Translate every user request using the 4-part contract in `references/prompt-templates.md`:
  1) Role & Deliverable Contract  2) Workspace Context & Session Pointers
  3) Hard Constraints & Degrees of Freedom  4) Verification & Acceptance Evidence.

## 5. Handling `blocked_needs_input` & Escalation
- Check `pac session status <id> --json`.
- Apply `references/escalation-policy.md`: auto-approve safe workspace actions; escalate irreversible, external, paid, or deliverable-changing decisions to the human user with concise options.
```

#### Skill #2：`skills/project-session-reader/SKILL.md`（Outline）
```markdown
---
name: project-session-reader
description: Read-only progressive search over past sessions within the CURRENT project directory across all Project Agents (Codex, Claude Code, Qwen Code, Antigravity, etc.) via `pac-ro`.
---
# Project Session Reader (Read-Only)

## When to Use
- When your prompt references a prior `session_id` (e.g., `--ref` from a previous design or coding pass).
- When you need historical design tokens, file decisions, or root-cause notes from earlier sessions in this same project.

## Strict Progressive Disclosure Workflow (NEVER dump full transcripts)
1. **Overview**: Run `pac-ro list --json` to see session IDs, agents, titles, summaries, and touched files.
2. **Targeted Search**: Run `pac-ro search "<keywords>" --limit 5 --json` (supports both English and Chinese substrings via SQLite FTS5 trigram).
3. **Bounded Read**: Run `pac-ro read <session_id> --summary` or `pac-ro read <session_id> --turns <start>:<end>` to inspect only the relevant turns.

## Guardrails
- Scoped strictly to the current project directory; do not attempt cross-project queries.
- Read-only: never attempt to modify `.pac/sessions.sqlite`.
```

### 7.3 分阶段实施路线图与验收标准

| 阶段 | 核心交付物 | 实机验收测试（Acceptance Criteria） |
|---|---|---|
| **Phase 1：MVP（最小闭环，约 3–5 天）** | 1. `pac project`（create/list/search/inspect/move/archive/delete）<br>2. `pac session` + `acpx` 主适配器（先打通 **Codex + Claude Code**）<br>3. 项目级 `.pac/sessions.sqlite`（FTS5 `trigram`）+ `pac-ro` 只读入口<br>4. Skill #1 & Skill #2 初版纯英文 `SKILL.md` | - 自动化单测全绿（含中文子串搜索、路径移动一致性、`pac-ro` 越权目录逃逸拦截测试）<br>- 端到端实测：Claw Agent 新建目录 → 调 Codex 产出文件 → 换 Claude Code 开新 Session 并用 `pac-ro` 检索前序 Codex 决策完成二次修改 |
| **Phase 2：多 Agent 扩展与稳态治理（约 1 周）** | 1. 接入 `acpx` 其余内置 Agent（**Qwen Code、Antigravity、Grok Build、DSH**）<br>2. 新增 **ZCode CLI JSON Adapter** 与 **Codex 原生 `app-server` Adapter**<br>3. 完善 `blocked_needs_input` 审批拦截与 `--async` 异步通知<br>4. 进程并发上限与空闲自动 `close` 治理 | - 每个已安装 Agent 跑通 `create → send → status → close` 冒烟测试<br>- 模拟越权命令触发 `blocked_needs_input`，验证 Claw 审批/拒绝闭环<br>- 连续跑 10 个任务验证底层活跃进程数不超过 `max_live_processes` |
| **Phase 3：双源同步与实战打磨（按需迭代）** | 1. `pac session sync-native`（导入手工运行的原生会话，支持内置解析器 + 可选 `cass --workspace`）<br>2. 补充垂直领域 Prompt 模板（平面设计 PSD 工作流、软件工程工作流）<br>3. 可选只读 WebUI（仅浏览项目/会话/交付物，零写接口） | - 手工运行一次 `codex` 后执行 `sync-native`，验证 `pac-ro search` 可检索且不混入其他目录会话<br>- 在真实微信/飞书 + OpenClaw 环境中跑通一条完整平面设计“首稿 → 次日二改”全链路 |

---

## 8. 动手编码前需确认的 4 个决策点

1. **运行环境定位**：是否确认采用 **WSL2 跑 OpenClaw + `pac` + `acpx`、原生 Windows 仅负责 Photoshop 等桌面软件桥接**？（若坚持纯原生 Windows，Phase 1 就需要优先上 `codex app-server` 与更激进的进程清理策略。）
2. **开发语言选择**：是否确认用 **TypeScript / Node.js 22+** 实现 `pac` / `pac-ro`？（与 OpenClaw 及 `acpx` 共享同一 Node 运行时，内置 `node:sqlite` 或 `better-sqlite3`，部署最轻；若偏爱单二进制免依赖也可选 Go/Rust。）
3. **首批实机打通的 Project Agent**：Phase 1 建议先验证 **2–3 个你本机已装好且已登录的工具**（例如 `codex` + `antigravity` + `claude`），其余按同一 Adapter 接口接入——你希望首批优先实测哪几个？
4. **手工会话补录策略**：是否需要引入 `cass` 作为可选同步器（注意其 `MIT + OpenAI/Anthropic Rider` 许可证），还是先只用我们自建的零依赖轻量 JSONL 解析器（覆盖 Codex / Claude / Qwen / ZCode）？
