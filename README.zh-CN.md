# project-agent-control

面向 Claw Agent（OpenClaw、Hermes 等）的跨平台命令行控制面，用于管理目录级 Project，并调度 Codex、Claude Code、Qwen Code、Antigravity、Grok Build、DSH、ZCode 等 Project Agent 会话。

- `pac`：给 Claw Agent 使用的读写控制面
- `pac-ro`：给 Project Agent 使用的、严格限定在当前项目内的只读会话检索入口
- `skills/` 下的 Skill 正文使用英文

英文说明见 [README.md](README.md)。架构计划见 [docs/PLAN.md](docs/PLAN.md)。环境安装细节（含中国大陆网络）见 [skills/claw-project-control/references/environment-setup.md](skills/claw-project-control/references/environment-setup.md)。

## 运行要求

- Node.js **>= 22.13.0**（使用内置 `node:sqlite`，Windows 上不需要 Visual Studio / `node-gyp` / C++ 工具链）
- npm
- Git（建议安装）
- `acpx`（驱动真实 ACP Project Agent 时需要；离线可用 `mock`）

## 中国大陆 Windows 安装路径（推荐）

很多用户电脑上事先没有 Node.js、npm、Git 或 `acpx`。在中国大陆的 Windows 环境中，`nodejs.org`、GitHub Releases、`winget` 或官方 npm 源可能很慢或无法访问。建议按下面顺序处理：

1. 打开 **PowerShell** 或 **CMD**，先做预检：

```powershell
node -v
npm -v
git --version
acpx --version
pac --version
pac-ro --version
```

2. 若 `node -v` 失败或版本低于 `22.13.0`，从 npmmirror 下载 Node.js 22 LTS 安装包（把版本号换成镜像索引中的最新 22.x 即可）：

```text
https://npmmirror.com/mirrors/node/latest-v22.x/
https://npmmirror.com/mirrors/node/v22.24.0/node-v22.24.0-x64.msi
https://npmmirror.com/mirrors/node/v22.24.0/node-v22.24.0-arm64.msi
https://npmmirror.com/mirrors/node/v22.24.0/node-v22.24.0-win-x64.zip
https://npmmirror.com/mirrors/node/v22.24.0/node-v22.24.0-win-arm64.zip
```

没有管理员权限时用 zip 便携包，解压后把目录加入用户 `PATH`。

3. 安装完成后**新开一个终端**。若当前 PowerShell 仍找不到 `node`，先刷新 PATH：

```powershell
$env:Path = [System.Environment]::GetEnvironmentVariable("Path", "Machine") + ";" + [System.Environment]::GetEnvironmentVariable("Path", "User")
node -v
npm -v
```

4. 若官方 npm 源较慢，切换到 npmmirror：

```powershell
npm config set registry https://registry.npmmirror.com
```

恢复官方源：

```powershell
npm config set registry https://registry.npmjs.org
```

5. 使用 `fnm` / `nvm-windows` 时，先设置镜像环境变量：

```powershell
$env:FNM_NODE_DIST_MIRROR = "https://npmmirror.com/mirrors/node/"
$env:NVM_NODEJS_ORG_MIRROR = "https://npmmirror.com/mirrors/node/"
```

6. 若 PowerShell 禁止运行脚本，优先改用 `npm.cmd` / `pac.cmd`，或仅对当前用户设置：

```powershell
Set-ExecutionPolicy -Scope CurrentUser RemoteSigned
```

不要把整机策略改成 `Unrestricted`。

7. 在本仓库安装并检查：

```powershell
npm install --registry=https://registry.npmmirror.com
npm run build
npm install -g . --registry=https://registry.npmmirror.com
npm install -g acpx --registry=https://registry.npmmirror.com
pac doctor
```

8. 如已启用本地代理，设置 `HTTP_PROXY` / `HTTPS_PROXY`，同时把 `localhost`、`npmmirror.com` 以及微信 / 飞书等国内 IM 相关地址放进 `NO_PROXY`，避免国内通道被代理绕路。

完整的 Windows / WSL2 / macOS / Linux 安装步骤、代理分流和 `pac doctor` 说明，以英文 Skill 文档 `environment-setup.md` 为准。

## 其他平台安装 Node.js 22 LTS

- **WSL2 / Linux**：`fnm`、`nvm`、NodeSource，或官方 / npmmirror 的 `.tar.xz`
- **macOS**：官方 `.pkg`、Homebrew `node@22`，或 `fnm` / `nvm`
- **Windows 国际网络**：官方 MSI / zip、`winget install OpenJS.NodeJS.LTS`、`fnm` / `nvm-windows`

WSL2 中请把 Node、`pac`、`acpx` 和 Project Agent 装在同一个 Linux 发行版里。

## 安装、升级与卸载

CLI（`pac` / `pac-ro`）和 Agent Skills 可以分开安装。需要可复现环境时请固定版本。

### 从本仓库安装 CLI

```bash
npm install
npm run build
npm install -g .
pac doctor
pac --help
pac-ro --help
```

### 从 GitHub 安装 CLI

```bash
npm install -g github:tigeregit/project-agent-control
```

固定版本：

```bash
npm install -g github:tigeregit/project-agent-control#v0.1.0
```

软件包发布到 npm 之后：

```bash
npm install -g project-agent-control
npm install -g project-agent-control@0.1.0
```

### 升级 CLI

```bash
npm install -g github:tigeregit/project-agent-control
# 或在发布到 npm 之后：
npm install -g project-agent-control@latest
```

### 卸载 CLI

```bash
npm uninstall -g project-agent-control
```

这会移除 `pac` 和 `pac-ro`，但**不会**删除项目元数据。

### 保留或删除 `~/.pac/` 数据

- 保留历史：不要动 `~/.pac/`（或 `$PAC_HOME`）。重新安装 CLI 后会继续使用同一套注册表、回收站和任务记录。
- 删除历史：确认不再需要项目注册表和软删除项目后，再删除 `~/.pac/`。

```bash
# 默认：只卸载 CLI，保留数据
npm uninstall -g project-agent-control

# 卸载 CLI 并删除本机控制面数据
npm uninstall -g project-agent-control
rm -rf ~/.pac
```

Windows PowerShell 可用 `Remove-Item -Recurse -Force "$env:USERPROFILE\.pac"` 删除数据。

### Agent Skills（`npx skills`）

```bash
npx skills add tigeregit/project-agent-control
npx skills add tigeregit/project-agent-control@v0.1.0 --skill claw-project-control
npx skills check
npx skills update
npx skills remove claw-project-control
npx skills remove project-session-reader
```

用户级安装请加 `-g`。`npx skills check` 只报告更新，不改文件。

### OpenClaw 与 Hermes

OpenClaw 从 Git 安装时要求源码根目录有 `SKILL.md`，因此请先克隆仓库，再安装各个 Skill 目录：

```bash
git clone https://github.com/tigeregit/project-agent-control.git
cd project-agent-control
openclaw skills install ./skills/claw-project-control
openclaw skills install ./skills/project-session-reader
```

固定版本时，先 `git checkout v0.1.0` 再执行上述安装命令。Git / 本地安装的 OpenClaw Skill，删除工作区 `skills/` 下对应目录即可卸载。

Hermes：

```bash
hermes skills install tigeregit/project-agent-control/skills/claw-project-control
hermes skills install tigeregit/project-agent-control/skills/project-session-reader
hermes skills check
hermes skills update
hermes skills uninstall claw-project-control
hermes skills uninstall project-session-reader
```

### 项目工作区内的 Skill

`pac project create` 和 `pac project init-skills` 只会把 `project-session-reader` 写到 `<project>/.agents/skills/project-session-reader/SKILL.md`，不会再创建 `.claude/`、`.codex/` 或 `.qwen/` 技能目录。

只移除注入的 reader：

```bash
pac project remove-skills <project>
```

同一项目里用户自己的其他 Skill 会保留。若旧版本还把 reader 复制到了 `.claude/`、`.codex/` 或 `.qwen/`，`remove-skills` 也只会删除这些遗留的 `project-session-reader` 目录。

创建项目时如果不想注入，可加 `--no-skills`。

### 可选的全局 `project-session-reader`

写入用户主目录是**明确选择加入**的。安装本 Skill 套件时应先询问用户；用户未回答或拒绝时，不要安装到 home 目录，继续使用项目内的 `<project>/.agents/skills/`。

```bash
pac skills install-reader --global
pac skills remove-reader --global
```

`install-reader --global` 会写入 `~/.agents/skills/project-session-reader/SKILL.md`。该文件已存在时，`pac project create` 默认不再向项目注入 `.agents/`，除非加上 `--project-skills`。`pac project create` 和 `pac doctor` 都不会自动写入 `~/.agents`。`remove-reader --global` 只删除全局的 `project-session-reader` 目录。

测试或沙箱可用 `PAC_AGENTS_HOME` 覆盖默认的 `~/.agents`（并尊重 `HOME` / `USERPROFILE`）。

### 中国大陆 / 受限网络

```bash
npm install --registry=https://registry.npmmirror.com
npm run build
npm install -g . --registry=https://registry.npmmirror.com
npm install -g github:tigeregit/project-agent-control --registry=https://registry.npmmirror.com
npm install -g acpx --registry=https://registry.npmmirror.com
npx --registry=https://registry.npmmirror.com skills add tigeregit/project-agent-control
```

## 快速开始

```bash
pac doctor --json
pac project create serum-poster --domain design --tags poster,psd --json
pac session create serum-poster --agent mock --title "layout pass" --json
pac session send <session_id> --prompt "Draft the first layout" --json
```

在项目目录内，Project Agent 使用只读入口：

```bash
pac-ro list --json
pac-ro search "暗金配色" --json
pac-ro read <session_id> --summary
```

## 常用命令

项目管理：`create` / `list` / `search` / `inspect` / `move` / `rename` / `archive` / `delete` / `init-skills` / `remove-skills`。全局 reader：`pac skills install-reader --global` / `pac skills remove-reader --global`。

- 默认删除是软删除，目录移到 `~/.pac/trash/`
- 物理清除必须同时提供 `--purge --confirm <slug>`
- 仍有 `running` 会话时，`move` 会拒绝执行

会话管理：`create` / `send` / `resume` / `status` / `wait` / `approve` / `list` / `rename` / `cancel` / `close` / `delete` / `sync-native`。

会话状态：`created`、`running`、`idle`、`blocked_needs_input`、`completed`、`failed`、`canceled`。

微信等短超时通道请先秒回确认，再使用 `pac session send --async`，随后轮询 `status` / `wait`。

## 开发与测试

```bash
npm run validate:skills
npm run typecheck
npm run build
npm test
npm pack --dry-run
```

可用环境变量 `PAC_HOME` 覆盖默认的 `~/.pac` 目录，用 `PAC_AGENTS_HOME` 覆盖默认的 `~/.agents` 目录。

## 许可证

MIT
