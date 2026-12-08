<div align="center">

<p>
  <img src="assets/banner.svg" alt="Antigravity-Chrome — Antigravity Net.Coffee Extension" width="100%" />
</p>

<h3>Antigravity Net.Coffee Extension · Security-Hardened Local Chrome AI Controller</h3>

<p>
  <strong>Zero External Dependencies · 127.0.0.1 Loopback Only · 20 Structured Browser Tools · Instant Kill Switch · Auditable Line-by-Line</strong>
</p>

<p>
  <a href="https://github.com/AIFansX/Antigravity-Chrome/actions/workflows/ci.yml"><img src="https://github.com/AIFansX/Antigravity-Chrome/actions/workflows/ci.yml/badge.svg" alt="Security & Protocol CI" /></a>
  <img src="https://img.shields.io/badge/Dependencies-0%20External-10b981?style=flat-square" alt="Zero Dependencies" />
  <img src="https://img.shields.io/badge/Chrome-Manifest%20V3-38bdf8?style=flat-square&logo=googlechrome&logoColor=white" alt="Manifest V3" />
  <img src="https://img.shields.io/badge/Node.js-%E2%89%A520-339933?style=flat-square&logo=nodedotjs&logoColor=white" alt="Node.js >= 20" />
  <img src="https://img.shields.io/badge/Antigravity-Net.Coffee%20Extension-8b5cf6?style=flat-square" alt="Antigravity Net.Coffee Extension" />
  <a href="../LICENSE"><img src="https://img.shields.io/badge/License-MIT-f59e0b?style=flat-square" alt="MIT License" /></a>
</p>

<p>
  <a href="../README.md">简体中文</a> · <strong>English</strong>
</p>

<p>
  <a href="#-security-architecture">Security</a> ·
  <a href="#-3-minute-quick-start">Quick Start</a> ·
  <a href="#-extension-files--repository-layout">Extension Files</a> ·
  <a href="#-all-20-structured-mcp-tools">20 Tools</a> ·
  <a href="#-verify-security-locally">Security Tests</a> ·
  <a href="#-contributors--acknowledgments">Contributors</a>
</p>

</div>

---

## ✨ Overview

**Antigravity-Chrome (Antigravity Net.Coffee Extension)** connects **Antigravity**, **Gemini**, **Codex**, **Claude Desktop**, **Cursor**, and any MCP-compatible AI agent to your **real, active local Google Chrome browser**—keeping your logged-in sessions intact while strictly isolating your operating system from harm.

Unlike remote-control wrappers that expose shell access, full-disk file writes, third-party public tunnels, or silent auto-updaters, Antigravity-Chrome enforces hard architectural safety boundaries:

- **Controls your real Chrome tabs** with deterministic interactive snapshots (`e1`, `e2`, ...), screenshots, React/Vue/Angular-compatible typing, and batch form filling / auto-login (`browser_fill_form`).
- **Cannot damage your computer**: zero shell execution, zero filesystem writes, zero public tunnels, zero auto-updaters, and zero arbitrary JavaScript evaluation.
- **Zero third-party runtime dependencies**: pure Node.js (≥ 20) + Chrome Manifest V3 standard APIs. Every single line can be audited in under 10 minutes.

---

## 🛡 Security Architecture

```mermaid
flowchart LR
    AI["Antigravity / Codex / Claude\n(MCP Host)"]
    MCP["Local MCP Server\nserver/index.mjs\n(stdio · 0 npm deps)"]
    WS["Hardened WebSocket Bridge\nws://127.0.0.1:18765/bridge\nHost + Origin + 256-bit Token"]
    EXT["Chrome MV3 Extension\nAntigravity Net.Coffee Extension\nKill Switch · Denylist · Audit"]
    TAB["HTTP(S) Web Pages\nStructured DOM Actions Only\n(No eval · No debugger)"]

    AI <-->|"JSON-RPC 2.0\n(stdio)"| MCP
    MCP <-->|"127.0.0.1 Loopback\nFirst-Frame Auth"| WS
    WS <-->|"chrome-extension://ID"| EXT
    EXT <-->|"chrome.scripting\n(Fixed Actions)"| TAB
```

### Security Audit Comparison

| Security Dimension | Typical Full-Access Bridges / Tunnel Tools | Antigravity-Chrome (Antigravity Net.Coffee Extension) |
| :--- | :--- | :--- |
| **Supply Chain** | Dozens to hundreds of npm packages | **0 third-party runtime dependencies** (100% stdlib) |
| **Network Exposure** | Public tunnels / 3rd-party TLS-terminating proxies | **Stdio MCP + `127.0.0.1` loopback only**, zero external network calls |
| **CSWSH & DNS Rebinding Defense** | Missing Origin/Host checks or tokens leaked in URLs | Strict `Host` check + `Origin: chrome-extension://<32-char-id>` + **first-frame 256-bit Pairing Token (`timingSafeEqual`, query params rejected)** |
| **Host OS Blast Radius** | Shell access, disk read/write, process control | **Zero shell, zero file writes, zero `child_process`** — strictly confined to HTTP(S) browser tabs |
| **Chrome Permissions** | High-risk `debugger`, `cookies`, `downloads`, `nativeMessaging` | **Never requests `debugger`, `cookies`, `downloads`, `history`, or `nativeMessaging`**; minimal MV3 set only (`tabs`, `scripting`, `storage`, `sidePanel`, `alarms`) |
| **Code Execution Surface** | Exposes `eval()` / arbitrary JS strings | **Zero arbitrary code evaluation** — fixed, parameterized DOM helpers only |
| **Privileged Protocol Isolation** | Risk of accessing internal/local pages | Dual-layer block on `chrome://`, `chrome-extension://`, `file://`, `javascript:`, `data:` |
| **Auto-Update Supply Risk** | Silent background downloads of unsigned code | **Zero auto-updater** — what you audit is what runs |
| **Human Oversight** | Silent background execution | **Instant Red Kill Switch** + 3 permission modes (`Full` / `Confirm` / `Read-Only`) + Domain Denylist + On-Page HUD + **Password-Redacted Local Audit Log** |

> Read the complete threat model and audit checklist in [SECURITY.md](../SECURITY.md).

---

## 📦 Extension Files & Repository Layout

The unpacked Chrome Manifest V3 extension (`extension/`)—including exact 16×16, 48×48, and 128×128 PNG icons—and the zero-dependency MCP server (`server/`) are ready to run straight from the repository without any build step:

```text
Antigravity-Chrome/
├── extension/                       # 🧩 Load this folder directly in chrome://extensions/
│   ├── manifest.json                #    Manifest V3 (Antigravity Net.Coffee Extension · Minimal perms)
│   ├── icons/                       #    Exact 16x16 / 48x48 / 128x128 PNG icons
│   ├── background/
│   │   ├── service-worker.js        #    MV3 worker: loopback WS, safety guardrails, approval gate, audit log
│   │   └── dom-actions.js           #    Fixed parameterized DOM primitives (snapshot, click, type, fill_form)
│   └── sidepanel/
│       ├── sidepanel.html           #    Side Panel control center (Kill Switch, pairing, modes, logs)
│       ├── sidepanel.css            #    Native light/dark theme adaptive stylesheet
│       └── sidepanel.js             #    Bilingual (EN/ZH) zero-inline-script controller
├── server/                          # 🔌 Zero-Dependency Local MCP Server (Node.js >= 20)
│   ├── index.mjs                    #    MCP JSON-RPC 2.0 over stdio entrypoint
│   ├── ws-bridge.mjs                #    Native RFC 6455 hardened WebSocket bridge (127.0.0.1 only)
│   └── tools-schema.mjs             #    20 tool schemas & server-side input/protocol guards
├── tests/
│   └── security-and-protocol.test.mjs # ✅ Automated attack simulations & end-to-end MCP tests
├── scripts/
│   └── generate-icons.mjs           #    Pure Node.js reproducible PNG icon generator
├── SECURITY.md                      #    Security architecture & audit guide
└── CHROMEWEBSTORE.md                #    Chrome Web Store submission metadata & justifications
```

---

## 🚀 3-Minute Quick Start

### Prerequisites
- **Google Chrome** (or Chromium / Edge / Brave with MV3 Side Panel support)
- **Node.js ≥ 20.0.0** (no `npm install` required)

### Step 1: Clone or Download the Repository

```bash
git clone https://github.com/AIFansX/Antigravity-Chrome.git
cd Antigravity-Chrome
```

Or click **`Code` → `Download ZIP`** on GitHub and extract it to a permanent folder.

### Step 2: Load the Chrome Extension (`extension/`)

1. Open `chrome://extensions/` in Chrome.
2. Enable **Developer mode** (top-right toggle).
3. Click **Load unpacked** (top-left) and select the **`extension`** folder inside this repository.
4. Pin **Antigravity-Chrome · 反重力 Net.Coffee 拓展** to your toolbar and click it to open the Side Panel.
5. Click **Copy** next to **Extension ID** (you can optionally pin this 32-char ID in Step 4 for maximum origin security).

### Step 3: Generate Your Local 256-bit Pairing Token

```bash
node server/index.mjs --print-token
```

This creates and prints a 64-char hex Pairing Token stored locally at `~/.Antigravity-Chrome/pairing-token` (`0600`). Rotate anytime with `node server/index.mjs --rotate-token`.

### Step 4: Configure Antigravity (or Any MCP Host)

#### 🟣 Antigravity (`~/.gemini/config/mcp_config.json`)

```json
{
  "mcpServers": {
    "antigravity-chrome": {
      "command": "node",
      "args": [
        "/absolute/path/to/Antigravity-Chrome/server/index.mjs"
      ],
      "env": {
        "CHROME_MCP_PORT": "18765",
        "CHROME_MCP_EXTENSION_ID": "<recommended: 32-char extension ID copied from Side Panel>"
      }
    }
  }
}
```

> 💡 Set `CHROME_MCP_TOKEN` in `env` if you prefer pure in-memory token configuration with zero disk writes.

<details>
<summary><b>📘 Codex CLI / Claude Desktop / Cursor Configuration</b></summary>

#### Codex CLI (`~/.codex/config.toml`)
```toml
[mcp_servers.antigravity-chrome]
command = "node"
args = ["/absolute/path/to/Antigravity-Chrome/server/index.mjs"]

[mcp_servers.antigravity-chrome.env]
CHROME_MCP_PORT = "18765"
CHROME_MCP_EXTENSION_ID = "<32-char-extension-id>"
```

#### Claude Desktop / Cursor
```json
{
  "mcpServers": {
    "antigravity-chrome": {
      "command": "node",
      "args": ["/absolute/path/to/Antigravity-Chrome/server/index.mjs"],
      "env": {
        "CHROME_MCP_PORT": "18765",
        "CHROME_MCP_EXTENSION_ID": "<32-char-extension-id>"
      }
    }
  }
}
```
</details>

### Step 5: Pair & Control

1. Reload MCP servers in Antigravity (or restart your AI client).
2. Open the **Antigravity-Chrome** Side Panel (use the top-right **EN / 中文** button to switch language anytime).
3. Paste your **Pairing Token** and click **Connect Local MCP**.
4. Once the status pill turns green (**Connected**), ask Antigravity to inspect, navigate, fill forms, or screenshot any allowed tab!

---

## 🧰 All 20 Structured MCP Tools

| Category | Tool | Description | Access |
| :--- | :--- | :--- | :---: |
| **Status & Tabs** | `browser_status` | Connection status, permission mode, kill switch & active tab info | Read |
| | `browser_list_tabs` | List open tabs with blocked/protected indicators | Read |
| | `browser_open_tab` | Open a new tab at an `http(s)://` URL | Action |
| | `browser_switch_tab` | Focus an existing tab (respects denylist) | Action |
| | `browser_close_tab` | Close a tab by ID (respects denylist) | Action |
| **Navigation** | `browser_navigate` | Navigate active/target tab to an `http(s)://` URL | Action |
| | `browser_go_back` | Navigate back in tab history | Action |
| | `browser_go_forward` | Navigate forward in tab history | Action |
| | `browser_reload` | Reload tab (optional cache bypass) | Action |
| **Observation** | `browser_snapshot` | Lightweight interactive DOM / accessibility tree with deterministic `e1, e2...` refs (traverses open Shadow DOM; **never echoes password plaintexts**) | Read |
| | `browser_read_page` | Extract clean visible page text with pagination | Read |
| | `browser_screenshot` | Capture visible viewport and return native MCP PNG/JPEG image | Read |
| **Interaction & Auto-Login** | `browser_click` | Click by `ref` or CSS selector with full pointer/mouse events | Action |
| | `browser_type` | Type into inputs, password fields, or `contenteditable` (React/Vue/Angular compatible; password values auto-redacted in audit logs) | Action |
| | `browser_fill_form` | Batch-fill login/multi-field forms (text, password, checkbox, radio, select) and optionally submit | Action |
| | `browser_select` | Select a `<select>` option by value or visible label | Action |
| | `browser_press_key` | Dispatch keyboard key events and modifiers (`Enter`, `Tab`, `Escape`, etc.) | Action |
| | `browser_hover` | Hover an element to reveal menus/tooltips | Read |
| | `browser_scroll` | Scroll page by direction/pixels or scroll element into view | Read |
| | `browser_wait_for` | Wait for text to appear/disappear, CSS selector match, or fixed delay | Read |

---

## 🧪 Verify Security Locally

Run the built-in zero-dependency security & protocol test suite:

```bash
npm test
```

It verifies live DNS Rebinding rejection, cross-site WebSocket origin rejection, extension ID pinning, query-token rejection, invalid token disconnection, dangerous URL protocol blocking, end-to-end MCP JSON-RPC 2.0 execution, and Manifest V3 static compliance.

---

## 🤝 Contributors & Acknowledgments

Initiated and maintained by **AIFansX (Net.Coffee)**, with gratitude to the platforms and AI engineering ecosystem that made this extension possible:

<div align="center">

| Contributor / Ecosystem | Role |
| :---: | :--- |
| **AIFansX · Net.Coffee** | Creator, security vision, and open-source maintainer (Antigravity Net.Coffee Extension) |
| **Google** | Chrome Manifest V3 platform, web security standards, and open developer ecosystem |
| **Gemini** | Multimodal intelligence and security architecture reasoning |
| **Antigravity** | Core engineering, zero-dependency MCP implementation, automated security audit & bilingual docs |

</div>

---

## 📄 License

Released under the [MIT License](../LICENSE). Security audits, issues, and pull requests are warmly welcome!
