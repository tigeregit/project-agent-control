# Environment Setup and Preflight

Use this playbook when the end user does **not** already have Node.js, npm, Git, or `acpx`. This is common on a fresh Windows PC, and especially common on Windows machines in Mainland China where `nodejs.org`, GitHub Releases, and the public npm registry may be slow or unreachable.

`pac` requires **Node.js >= 22.13.0**. That version ships built-in `node:sqlite`, so Windows users do **not** need Visual Studio Build Tools, `node-gyp`, or a C++ toolchain.

Do not start project or session commands until required checks pass.

## 1. Preflight checks

Run these commands first. Prefer `pac doctor --json` once `pac` itself is installed.

### Windows PowerShell

```powershell
node -v
npm -v
git --version
acpx --version
pac --version
pac-ro --version
pac doctor --json
```

### Windows CMD

```bat
node -v
npm -v
git --version
acpx --version
pac --version
pac-ro --version
pac doctor --json
```

### WSL2, macOS, and Linux

```bash
node -v
npm -v
git --version
acpx --version
pac --version
pac-ro --version
pac doctor --json
```

### How to read the result

| Check | Required? | Pass condition |
|---|---|---|
| `node -v` | Yes | Version `>= 22.13.0` (Node 22 LTS or newer that still includes `node:sqlite`) |
| `npm -v` | Yes | npm is on `PATH` (it ships with the official Node.js installer) |
| `git --version` | Recommended | Needed for `pac project create --git-init` and most coding projects |
| `acpx --version` | Needed for live Project Agents | Required before Codex / Claude / Qwen / Antigravity / Grok Build / DSH sessions |
| `pac --version` / `pac-ro --version` | Yes | Both CLIs from this package are on `PATH` |
| `pac doctor` | Yes | Every **required** check is `ok` |

If `node` is missing or older than 22.13.0, install Node.js 22 LTS using the platform section below. If the machine is in Mainland China, start with the China network section before downloading from `nodejs.org` or `registry.npmjs.org`.

After any install, **open a new terminal** (or reload `PATH`) and re-run the preflight checks.

## 2. Install Node.js 22 LTS

Use the current Node.js 22 LTS release. As of this writing, a known-good build is **v22.24.0**. Always prefer the latest 22.x that is still `>= 22.13.0`.

Confirm architecture first:

- Windows / Linux / WSL2: `echo %PROCESSOR_ARCHITECTURE%` (CMD), `$env:PROCESSOR_ARCHITECTURE` (PowerShell), or `uname -m`
- Typical values: `AMD64` / `x86_64` → x64; `ARM64` / `aarch64` → arm64

### 2.1 Windows (native)

Pick **one** method.

**A. Official MSI (simplest for most users)**

1. Download the 64-bit or ARM64 installer:
   - x64: `https://nodejs.org/dist/latest-v22.x/node-v22.24.0-x64.msi`
   - arm64: `https://nodejs.org/dist/latest-v22.x/node-v22.24.0-arm64.msi`
2. Run the MSI, keep "Add to PATH" enabled, finish the wizard.
3. Open a **new** PowerShell window and run `node -v` and `npm -v`.

**B. Portable zip (no admin rights)**

1. Download:
   - x64: `https://nodejs.org/dist/latest-v22.x/node-v22.24.0-win-x64.zip`
   - arm64: `https://nodejs.org/dist/latest-v22.x/node-v22.24.0-win-arm64.zip`
2. Extract to a stable folder, for example `C:\nodejs`.
3. Add that folder to the user `PATH`.

**C. winget**

```powershell
winget install OpenJS.NodeJS.LTS
```

If winget cannot reach Microsoft or GitHub, skip to the China mirror MSI/zip fallback.

**D. fnm or nvm-windows**

```powershell
# fnm
fnm install 22
fnm use 22
fnm default 22

# nvm-windows
nvm install 22.24.0
nvm use 22.24.0
```

**Reload PATH in the current PowerShell session** after an MSI or PATH edit:

```powershell
$env:Path = [System.Environment]::GetEnvironmentVariable("Path", "Machine") + ";" + [System.Environment]::GetEnvironmentVariable("Path", "User")
node -v
npm -v
```

**ExecutionPolicy caveats**

- Official MSI / zip installs do **not** require changing ExecutionPolicy.
- `fnm`, `nvm-windows`, and some npm global shims are `.ps1` files. If PowerShell reports that running scripts is disabled:

```powershell
Get-ExecutionPolicy -List
Set-ExecutionPolicy -Scope CurrentUser RemoteSigned
```

- Prefer CMD (`npm.cmd`, `npx.cmd`, `pac.cmd`) when a locked-down machine blocks PowerShell scripts.
- Do **not** set `Unrestricted` machine-wide.

### 2.2 WSL2 and Linux

**fnm**

```bash
curl -fsSL https://fnm.vercel.app/install | bash
# open a new shell, then:
fnm install 22
fnm use 22
fnm default 22
```

**nvm**

```bash
curl -fsSL https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.3/install.sh | bash
# open a new shell, then:
nvm install 22
nvm use 22
nvm alias default 22
```

**NodeSource (Debian/Ubuntu)**

```bash
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt-get install -y nodejs
```

**Official tarball**

```bash
# x64 example; use linux-arm64 on ARM
curl -fsSLO https://nodejs.org/dist/latest-v22.x/node-v22.24.0-linux-x64.tar.xz
sudo tar -xJf node-v22.24.0-linux-x64.tar.xz -C /usr/local --strip-components=1
node -v
```

On WSL2, install Node **inside Linux**, not only on the Windows host. Keep `pac`, `acpx`, and Project Agents in the same WSL2 distro whenever possible.

### 2.3 macOS

**Official pkg**

- Apple Silicon or Intel: `https://nodejs.org/dist/latest-v22.x/node-v22.24.0.pkg`

**Homebrew**

```bash
brew install node@22
brew link --overwrite --force node@22
```

**fnm / nvm**

```bash
fnm install 22 && fnm use 22
# or
nvm install 22 && nvm use 22
```

## 3. Mainland China network environment

Use this section when `nodejs.org`, `github.com`, `registry.npmjs.org`, or `winget` downloads fail, stall, or are extremely slow. Prefer domestic mirrors first; use a proxy only when a required host has no reliable mirror.

### 3.1 Node.js download mirror

Mirror root (same layout as `https://nodejs.org/dist/`):

```text
https://npmmirror.com/mirrors/node/
```

Index of current 22.x builds:

```text
https://npmmirror.com/mirrors/node/latest-v22.x/
https://npmmirror.com/mirrors/node/index.json
```

**Windows x64 / arm64 direct fallback** (replace `v22.24.0` with the latest 22.x from the index if needed):

```text
https://npmmirror.com/mirrors/node/v22.24.0/node-v22.24.0-x64.msi
https://npmmirror.com/mirrors/node/v22.24.0/node-v22.24.0-arm64.msi
https://npmmirror.com/mirrors/node/v22.24.0/node-v22.24.0-win-x64.zip
https://npmmirror.com/mirrors/node/v22.24.0/node-v22.24.0-win-arm64.zip
```

PowerShell download example:

```powershell
$dir = "$env:USERPROFILE\Downloads"
Invoke-WebRequest -Uri "https://npmmirror.com/mirrors/node/v22.24.0/node-v22.24.0-x64.msi" -OutFile "$dir\node-v22.24.0-x64.msi"
Start-Process msiexec.exe -Wait -ArgumentList "/i `"$dir\node-v22.24.0-x64.msi`""
```

Use the zip URLs when the user cannot run an MSI.

Linux / WSL2 tarball fallback:

```bash
curl -fL -o node-v22.24.0-linux-x64.tar.xz \
  https://npmmirror.com/mirrors/node/v22.24.0/node-v22.24.0-linux-x64.tar.xz
```

macOS pkg fallback:

```bash
curl -fL -o node-v22.24.0.pkg \
  https://npmmirror.com/mirrors/node/v22.24.0/node-v22.24.0.pkg
```

### 3.2 Version-manager mirrors

Set these **before** `fnm install` / `nvm install`:

```bash
# Linux, WSL2, macOS, Git Bash
export FNM_NODE_DIST_MIRROR=https://npmmirror.com/mirrors/node/
export NVM_NODEJS_ORG_MIRROR=https://npmmirror.com/mirrors/node/
```

```powershell
# Windows PowerShell (current session)
$env:FNM_NODE_DIST_MIRROR = "https://npmmirror.com/mirrors/node/"
$env:NVM_NODEJS_ORG_MIRROR = "https://npmmirror.com/mirrors/node/"
```

Persist for the user if installs will be repeated:

```powershell
[System.Environment]::SetEnvironmentVariable("FNM_NODE_DIST_MIRROR", "https://npmmirror.com/mirrors/node/", "User")
[System.Environment]::SetEnvironmentVariable("NVM_NODEJS_ORG_MIRROR", "https://npmmirror.com/mirrors/node/", "User")
```

### 3.3 npm registry mirror

Per-command (does not change global config):

```bash
npm install -g acpx --registry=https://registry.npmmirror.com
npm install -g project-agent-control --registry=https://registry.npmmirror.com
```

Persistent:

```bash
npm config set registry https://registry.npmmirror.com
npm config get registry
```

Restore the official registry later:

```bash
npm config set registry https://registry.npmjs.org
# or
npm config delete registry
```

If a corporate or campus network intercepts TLS, fix the proxy first rather than disabling certificate checks.

### 3.4 Proxy and split routing

If the user already has a local HTTP proxy (common ports: `7890`, `10809`, `20171`):

```bash
export HTTP_PROXY=http://127.0.0.1:7890
export HTTPS_PROXY=http://127.0.0.1:7890
export NO_PROXY=localhost,127.0.0.1,::1,.npmmirror.com,registry.npmmirror.com
```

```powershell
$env:HTTP_PROXY = "http://127.0.0.1:7890"
$env:HTTPS_PROXY = "http://127.0.0.1:7890"
$env:NO_PROXY = "localhost,127.0.0.1,::1,.npmmirror.com,registry.npmmirror.com"
```

Split-routing rules:

- Keep domestic IM and local endpoints **direct** when a proxy is enabled. Add the user's WeChat / Feishu / local gateway hosts to `NO_PROXY` if those clients break under a global proxy.
- Keep `npmmirror.com` on `NO_PROXY` so Node and npm downloads do not hairpin through an overseas proxy.
- Do not put API keys or proxy passwords into project files, prompts, or session logs.
- After changing proxy variables, open a new terminal and re-run `pac doctor`.

## 4. Install Git (when missing)

- Windows: `winget install Git.Git`, or the official installer from `https://git-scm.com/download/win`. If those downloads fail, use a trusted domestic mirror the user already has, then confirm with `git --version`.
- macOS: `xcode-select --install` or `brew install git`
- Debian/Ubuntu/WSL2: `sudo apt-get update && sudo apt-get install -y git`

Git is not required to run `pac doctor` or the `mock` adapter, but it is required for `--git-init`.

## 5. Install `acpx`, `pac`, and `pac-ro`

`pac` and `pac-ro` ship in this package. Until the package is published to a public registry, install from GitHub or a local checkout.

### From a local checkout

```bash
# from the project-agent-control repository
npm install
npm run build
npm install -g .
pac --version
pac-ro --version
```

### From GitHub, including a pinned tag

```bash
npm install -g github:tigeregit/project-agent-control
npm install -g github:tigeregit/project-agent-control#v0.1.0
```

After the package is published to npm:

```bash
npm install -g project-agent-control
npm install -g project-agent-control@0.1.0
```

### Global install, default network

```bash
npm install -g acpx
npm install -g .
pac doctor --json
```

`acpx` itself requires Node.js `>= 22.13.0`.

### Global install, Mainland China mirrors

```bash
npm install -g acpx --registry=https://registry.npmmirror.com
npm install -g . --registry=https://registry.npmmirror.com
npm install -g github:tigeregit/project-agent-control --registry=https://registry.npmmirror.com
pac doctor --json
```

Windows PowerShell is the same commands. If `pac` is not found after `npm install -g`, reload `PATH` as shown in the Windows section and confirm the npm global bin directory is on `PATH`:

```bash
npm prefix -g
```

Typical locations:

- Windows: `%AppData%\npm`
- macOS / Linux / WSL2: `$(npm prefix -g)/bin`

### What `pac doctor` verifies

`pac doctor` checks Node.js version, npm, Git, `acpx`, `pac` / `pac-ro`, built-in `node:sqlite` + FTS5/`trigram`, and that `~/.pac` (or `PAC_HOME`) is writable. Required failures exit non-zero. Optional missing tools (`git`, `acpx`, `zcode`) are warnings so the `mock` adapter can still be used offline.

## 6. Upgrade and uninstall

### Upgrade the CLI

```bash
npm install -g github:tigeregit/project-agent-control
# or, once published:
npm install -g project-agent-control@latest
```

On a restricted network, add `--registry=https://registry.npmmirror.com`.

### Uninstall the CLI

```bash
npm uninstall -g project-agent-control
```

Uninstalling the package removes `pac` and `pac-ro`. It leaves project workspaces and `~/.pac/` untouched.

### Keep or remove `~/.pac/` data

- Keep `~/.pac/` (or `$PAC_HOME`) to retain the project registry, trash, and job records for a later reinstall.
- Delete that directory only after the user confirms the history is no longer needed:

```bash
rm -rf ~/.pac
```

Windows PowerShell:

```powershell
Remove-Item -Recurse -Force "$env:USERPROFILE\.pac"
```

### Install, check, update, and remove Agent Skills

```bash
npx skills add tigeregit/project-agent-control
npx skills add tigeregit/project-agent-control@v0.1.0 --skill claw-project-control
npx skills check
npx skills update
npx skills remove claw-project-control
npx skills remove project-session-reader
```

Restricted network:

```bash
npx --registry=https://registry.npmmirror.com skills add tigeregit/project-agent-control
```

OpenClaw (clone first; Git installs need `SKILL.md` at the source root):

```bash
git clone https://github.com/tigeregit/project-agent-control.git
cd project-agent-control
git checkout v0.1.0   # optional pin
openclaw skills install ./skills/claw-project-control
openclaw skills install ./skills/project-session-reader
```

Remove a Git/local OpenClaw skill by deleting its directory under the agent workspace `skills/` folder.

Hermes:

```bash
hermes skills install tigeregit/project-agent-control/skills/claw-project-control
hermes skills install tigeregit/project-agent-control/skills/project-session-reader
hermes skills check
hermes skills update
hermes skills uninstall claw-project-control
hermes skills uninstall project-session-reader
```

Inside a managed project, `pac project create` and `pac project init-skills` write `project-session-reader` only to `<project>/.agents/skills/project-session-reader/SKILL.md`. Remove that injected reader with `pac project remove-skills <project>`. Older pac versions may also have copied the reader into `.claude/`, `.codex/`, or `.qwen/`; `remove-skills` deletes only those leftover `project-session-reader` folders and leaves unrelated skills in place.

### Global `project-session-reader` (opt-in)

When installing this skill suite, **ask the user** whether they want `project-session-reader` installed globally under `~/.agents/skills/`. A global copy lets Project Agents find the reader without a per-project `.agents/` directory.

- If the user agrees, run `pac skills install-reader --global`. That writes `~/.agents/skills/project-session-reader/SKILL.md`.
- If the user does not answer, or declines, **do not install into the home directory**. Keep the reader project-local under `<project>/.agents/skills/`.
- `pac project create` and `pac doctor` never write to `~/.agents` on their own.
- After a global install, `pac project create` skips the per-project `.agents/` copy unless `--project-skills` is passed. `--no-skills` also skips project injection.
- Remove a global copy with `pac skills remove-reader --global`. That command deletes only `project-session-reader` under `~/.agents/skills/` and leaves unrelated global skills in place.

## 7. Recommended order for a blank Windows PC in Mainland China

1. Run the PowerShell preflight checks.
2. Download the Node.js 22 LTS x64 or arm64 **MSI or zip** from `https://npmmirror.com/mirrors/node/`.
3. Install Node, open a new terminal, reload `PATH`, confirm `node -v` is `>= 22.13.0`.
4. Set `npm config set registry https://registry.npmmirror.com` if the official registry is slow.
5. Install Git if `git --version` fails.
6. Build/install this package, then `npm install -g acpx --registry=https://registry.npmmirror.com`.
7. Run `pac doctor --json` and only then create the first project.

## 8. Claw Agent behavior

- If any required preflight command fails, stop and repair the environment. Do not improvise a second control plane.
- Explain each install step in the user's language, but keep Skill files and CLI flags in English.
- Ask before changing machine-wide settings (`ExecutionPolicy`, system `PATH`, persistent proxy variables). User-scoped changes are preferred.
- Never disable TLS verification to "make the mirror work".
- After bootstrap, continue with `pac project search` / `pac project create`.
