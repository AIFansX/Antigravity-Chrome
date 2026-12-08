<div align="center">

<p>
  <img src="docs/assets/banner.svg" alt="Antigravity-Chrome — 反重力 Net.Coffee 拓展" width="100%" />
</p>

<h3>反重力 Net.Coffee 拓展 · 安全可控的本地 Chrome AI 控制器</h3>

<p>
  <strong>零第三方依赖 · 仅 127.0.0.1 本机回环 · 20 个结构化浏览器工具 · 一键红色急停 · 开源可逐行审计</strong>
</p>

<p>
  <a href="https://github.com/AIFansX/Antigravity-Chrome/actions/workflows/ci.yml"><img src="https://github.com/AIFansX/Antigravity-Chrome/actions/workflows/ci.yml/badge.svg" alt="Security & Protocol CI" /></a>
  <img src="https://img.shields.io/badge/Dependencies-0%20External-10b981?style=flat-square" alt="Zero Dependencies" />
  <img src="https://img.shields.io/badge/Chrome-Manifest%20V3-38bdf8?style=flat-square&logo=googlechrome&logoColor=white" alt="Manifest V3" />
  <img src="https://img.shields.io/badge/Node.js-%E2%89%A520-339933?style=flat-square&logo=nodedotjs&logoColor=white" alt="Node.js >= 20" />
  <img src="https://img.shields.io/badge/Antigravity-Net.Coffee%20Extension-8b5cf6?style=flat-square" alt="Antigravity Net.Coffee Extension" />
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-f59e0b?style=flat-square" alt="MIT License" /></a>
</p>

<p>
  <strong>简体中文</strong> · <a href="docs/README_EN.md">English</a>
</p>

<p>
  <a href="#-为什么禁得起安全审查">安全架构</a> ·
  <a href="#-3-分钟完整接入教程">完整教程</a> ·
  <a href="#-拓展目录与仓库结构">拓展文件</a> ·
  <a href="#-全部-20-个结构化-mcp-工具">工具清单</a> ·
  <a href="#-本地安全自检">安全测试</a> ·
  <a href="#-contributors--致谢">Contributors</a>
</p>

</div>

---

## ✨ 项目简介

**Antigravity-Chrome（反重力 Net.Coffee 拓展）** 是一款专为 **Antigravity（反重力）**、**Gemini**、**Codex**、**Claude Desktop**、**Cursor** 等 MCP 智能体打造的**本地真实 Chrome 浏览器安全控制器**。

传统方案要么新开一个无登录态的临时无头浏览器，要么通过全权远程桌面/第三方免费隧道暴露整台电脑的 Shell 与全盘权限。本项目反其道而行之：

- **直接复用你正在使用的真实 Chrome**（保留登录态、支持结构化页面快照、截图、表单填写与自动登录）；
- **绝不触碰操作系统底层**（无 Shell、无文件写权限、无远程穿透、无自动热更新、无任意代码执行）；
- **零第三方运行时依赖**：整个服务端 + 扩展不到千行核心代码，任何开发者或安全审计员都能在 **10 分钟内逐行读完并验证**。

---

## 🛡 为什么禁得起安全审查？

```mermaid
flowchart LR
    AI["Antigravity / Codex / Claude\n(MCP Host)"]
    MCP["Local MCP Server\nserver/index.mjs\n(stdio · 0 npm deps)"]
    WS["Hardened WebSocket Bridge\nws://127.0.0.1:18765/bridge\nHost + Origin + 256-bit Token"]
    EXT["Chrome MV3 Extension\n反重力 Net.Coffee 拓展\nKill Switch · Denylist · Audit"]
    TAB["HTTP(S) Web Pages\nStructured DOM Actions Only\n(No eval · No debugger)"]

    AI <-->|"JSON-RPC 2.0\n(stdio)"| MCP
    MCP <-->|"127.0.0.1 Loopback\nFirst-Frame Auth"| WS
    WS <-->|"chrome-extension://ID"| EXT
    EXT <-->|"chrome.scripting\n(Fixed Actions)"| TAB
```

### 核心安全不变量对比

| 安全维度 | 常见全权代理 / 远程穿透工具 | Antigravity-Chrome（反重力 Net.Coffee 拓展） |
| :--- | :--- | :--- |
| **第三方依赖链** | 数十至数百个 npm 包，供应链风险高 | **0 个第三方运行时依赖**（100% 原生 Node.js + 浏览器标准 API） |
| **网络暴露面** | 开放公网隧道 / 第三方代理终结 TLS | **纯 `stdio` MCP + 仅监听 `127.0.0.1`**，零公网监听、零遥测外联 |
| **防跨站劫持 & DNS Rebinding** | 往往仅校验端口或把 Token 拼在 URL 中 | 强制校验 `Host` + `Origin: chrome-extension://<32位ID>` + **首帧 256-bit Token（`timingSafeEqual`，严禁 URL Query 传密钥）** |
| **主机破坏面** | 暴露 Shell、全盘文件读写、进程与桌面操控 | **零 Shell、零本地文件写、零 `child_process`**，严格限定浏览器内 HTTP(S) 页面 |
| **Chrome 权限最小化** | 申请 `debugger`、`cookies`、`downloads` 等高危权限 | **绝不申请 `debugger` / `cookies` / `downloads` / `history` / `nativeMessaging`**；仅用 `tabs`、`scripting`、`storage`、`sidePanel`、`alarms` |
| **代码执行边界** | 开放 `eval()` / 任意 JS 注入 | **零任意 JS 执行**，全部操控走预定义、严格参数化的结构化 DOM 原语 |
| **协议硬隔离** | 偶发越权访问系统页或本地文件 | 服务端与扩展**双重硬拦截** `chrome://`、`chrome-extension://`、`file://`、`javascript:`、`data:` |
| **自动热更新风险** | 后台静默拉取无签名远程代码 | **零自动热更新**，本地源码即运行物 |
| **人类掌控力** | 后台暗箱操作，难即时止损 | 侧边栏**一键红色急停（Kill Switch）** + 三档权限（完全控制 / 操作前审批 / 只读）+ 域名黑名单 + 页面右上角 AI 提示角标 + **密码自动脱敏审计日志** |

> 完整威胁模型与安全审计白皮书请参阅 [SECURITY.md](SECURITY.md)。

---

## 📦 拓展目录与仓库结构

本仓库已直接包含完整的 **Chrome Manifest V3 拓展文件（`extension/` 目录，含 16/48/128 像素 PNG 图标）** 与 **零依赖本地 MCP 服务端（`server/` 目录）**，克隆或下载 ZIP 后无需构建即可直接加载使用：

```text
Antigravity-Chrome/
├── extension/                       # 🧩 Chrome Manifest V3 拓展目录（加载解压拓展时直接选此目录！）
│   ├── manifest.json                #    MV3 清单（反重力 Net.Coffee 拓展 · 最小权限 · 严格 CSP）
│   ├── icons/                       #    精确尺寸 PNG 图标（16x16 / 48x48 / 128x128）
│   ├── background/
│   │   ├── service-worker.js        #    MV3 后台服务：回环 WS 连接、安全策略、审批门控、脱敏审计
│   │   └── dom-actions.js           #    固定参数化 DOM 操作原语（快照、点击、输入、批量填表等）
│   └── sidepanel/
│       ├── sidepanel.html           #    侧边栏控制台（急停、配对、三档模式、黑名单、日志）
│       ├── sidepanel.css            #    原生 Light/Dark 双主题自适应样式
│       └── sidepanel.js             #    中/英双语无内联脚本交互控制器
├── server/                          # 🔌 零依赖本地 MCP Server（Node.js >= 20）
│   ├── index.mjs                    #    MCP JSON-RPC 2.0 over stdio 入口
│   ├── ws-bridge.mjs                #    原生 RFC 6455 安全 WebSocket 桥（仅 127.0.0.1）
│   └── tools-schema.mjs             #    20 个工具 Schema 与服务端前置安全校验
├── tests/
│   └── security-and-protocol.test.mjs # ✅ 自动化安全攻击模拟 + MCP 协议端到端测试
├── scripts/
│   └── generate-icons.mjs           #    纯 Node.js 可复现 PNG 图标生成脚本
├── docs/
│   ├── README_EN.md                 #    完整英文文档
│   └── assets/banner.svg            #    项目 Hero Banner
├── SECURITY.md                      #    安全架构与审计白皮书
└── CHROMEWEBSTORE.md                #    Chrome Web Store 提审元数据与权限说明
```

---

## 🚀 3 分钟完整接入教程

### 环境要求
- **Google Chrome**（或 Chromium / Edge / Brave，支持 Manifest V3 Side Panel）
- **Node.js ≥ 20.0.0**（无需执行 `npm install`，零外部依赖）

### 第 1 步：获取项目源码（含 Chrome 拓展文件）

```bash
git clone https://github.com/AIFansX/Antigravity-Chrome.git
cd Antigravity-Chrome
```

> 不使用 Git 的用户也可以直接点击仓库右上角绿色 **`Code` → `Download ZIP`** 下载并解压到本地任意稳定目录（如 `D:\chrome-mcp-pilot` 或 `~/chrome-mcp-pilot`）。

---

### 第 2 步：在 Chrome 中加载「反重力 Net.Coffee 拓展」

1. 打开 Chrome，在地址栏输入 **`chrome://extensions/`** 并回车；
2. 打开页面右上角的 **开发者模式（Developer mode）** 开关；
3. 点击左上角的 **加载已解压的扩展程序（Load unpacked）**；
4. 选择本项目内的 **`extension`** 文件夹（即包含 `manifest.json` 的目录）；
5. 建议点击地址栏右侧拼图图标，将 **Antigravity-Chrome · 反重力 Net.Coffee 拓展** 固定（Pin）到工具栏；
6. 点击该图标，即可在浏览器右侧呼出控制台，并可点击 **复制** 获取本机专属的 32 位 **扩展 ID（Extension ID）**。

---

### 第 3 步：生成本机 256-bit Pairing Token

在项目目录打开终端执行：

```bash
node server/index.mjs --print-token
```

终端会输出一个 64 位随机十六进制 **Pairing Token**（自动以 `0600` 权限保存在 `~/.Antigravity-Chrome/pairing-token`）。  
随时可运行 `node server/index.mjs --rotate-token` 轮换新密钥。

---

### 第 4 步：接入 Antigravity（反重力）或其他 MCP 客户端

#### 🟣 Antigravity（反重力）配置（推荐）

编辑全局配置文件 `~/.gemini/config/mcp_config.json`（Windows 路径为 `C:\Users\<你的用户名>\.gemini\config\mcp_config.json`）：

```json
{
  "mcpServers": {
    "antigravity-chrome": {
      "command": "node",
      "args": [
        "D:/Antigravity-Chrome/server/index.mjs"
      ],
      "env": {
        "CHROME_MCP_PORT": "18765",
        "CHROME_MCP_EXTENSION_ID": "<强烈推荐：填入第2步复制的32位扩展ID，严格锁定唯一来源>"
      }
    }
  }
}
```

> 💡 **路径提示**：请将 `D:/Antigravity-Chrome/server/index.mjs` 替换为你本机实际存放路径（Windows 路径在 JSON 中建议使用正斜杠 `/`）。  
> 💡 **无盘密钥模式**：若在 `env` 中额外设置 `"CHROME_MCP_TOKEN": "你自定义的至少16位随机密钥"`，服务端将纯内存运行，完全不读写磁盘密钥文件。

<details>
<summary><b>📘 展开查看 Codex CLI / Claude Desktop / Cursor 配置方式</b></summary>

#### Codex CLI (`~/.codex/config.toml`)
```toml
[mcp_servers.antigravity-chrome]
command = "node"
args = ["/path/to/Antigravity-Chrome/server/index.mjs"]

[mcp_servers.antigravity-chrome.env]
CHROME_MCP_PORT = "18765"
CHROME_MCP_EXTENSION_ID = "<你的32位扩展ID>"
```

#### Claude Desktop (`claude_desktop_config.json`) / Cursor (`~/.cursor/mcp.json`)
```json
{
  "mcpServers": {
    "antigravity-chrome": {
      "command": "node",
      "args": ["/path/to/Antigravity-Chrome/server/index.mjs"],
      "env": {
        "CHROME_MCP_PORT": "18765",
        "CHROME_MCP_EXTENSION_ID": "<你的32位扩展ID>"
      }
    }
  }
}
```
</details>

---

### 第 5 步：侧边栏配对并开始使用

1. 在 Antigravity 中刷新或重启会话以加载 `chrome-mcp-pilot` MCP 服务；
2. 点击 Chrome 工具栏上的 **Antigravity-Chrome** 图标打开右侧边栏（右上角可一键切换 **中文 / EN**）；
3. 粘贴第 3 步生成的 **Pairing Token**，点击 **连接本机 MCP**；
4. 顶部状态灯变绿显示 **「已连接」**（图标角标亮起绿色 `ON`）即可直接对话控制浏览器：

> 💬 **示例指令**：
> - *「列出我当前 Chrome 打开的所有标签页，并帮我总结当前页面的核心内容」*
> - *「用 Chrome 打开某后台地址，先 `browser_snapshot` 识别登录框，再用 `browser_fill_form` 帮我登录并截图确认」*
> - *「如果我不放心，我现在把侧边栏切到『操作前审批』模式，你每次点击或输入前等我在浏览器里点允许」*

---

## 🧰 全部 20 个结构化 MCP 工具

| 分类 | 工具名 | 说明 | 属性 |
| :--- | :--- | :--- | :---: |
| **状态与标签页** | `browser_status` | 查询连接状态、权限模式、急停状态与当前活动标签页 | 只读 |
| | `browser_list_tabs` | 列出打开的标签页（自动标记黑名单或受保护系统页） | 只读 |
| | `browser_open_tab` | 新建标签页并访问 `http(s)://` URL | 交互 |
| | `browser_switch_tab` | 切换到指定标签页并置前窗口（受黑名单保护） | 交互 |
| | `browser_close_tab` | 关闭指定标签页（受黑名单保护） | 交互 |
| **页面导航** | `browser_navigate` | 导航当前/指定标签页到目标 URL 并等待加载完成 | 交互 |
| | `browser_go_back` | 浏览器后退 | 交互 |
| | `browser_go_forward` | 浏览器前进 | 交互 |
| | `browser_reload` | 刷新当前页面（可选跳过缓存） | 交互 |
| **多模态感知** | `browser_snapshot` | 生成结构化交互元素树（分配 `e1, e2...` 引用，穿透开放 Shadow DOM，**绝不回显密码框明文**） | 只读 |
| | `browser_read_page` | 提取干净的页面标题与正文文本（支持分页） | 只读 |
| | `browser_screenshot` | 捕获当前可见标签页并返回原生 MCP PNG/JPEG 图像 | 只读 |
| **交互与自动登录** | `browser_click` | 按 `ref` 或选择器点击元素（自动滚动、完整 Pointer/Mouse 事件） | 交互 |
| | `browser_type` | 向输入框/密码框/富文本输入文本（兼容 React/Vue/Angular，密码日志自动脱敏） | 交互 |
| | `browser_fill_form` | **一键批量填表/自动登录**（支持文本、密码、复选框、单选、下拉框 + 提交） | 交互 |
| | `browser_select` | 选择 `<select>` 下拉框选项 | 交互 |
| | `browser_press_key` | 派发键盘按键与组合修饰键（`Enter` / `Tab` / `Escape` 等） | 交互 |
| | `browser_hover` | 鼠标悬停触发下拉菜单或 Tooltip | 只读 |
| | `browser_scroll` | 向上/下/顶/底或滚动到目标元素 | 只读 |
| | `browser_wait_for` | 智能等待文本出现/消失、选择器就绪或固定延时 | 只读 |

---

## 🧪 本地安全自检

本项目自带无需安装任何测试框架的原生自动化安全测试套件，随时运行即可验证全部安全边界：

```bash
npm test
```

测试覆盖项：
1. **抗 DNS Rebinding**：伪造 `Host: evil.attacker.com` 发起升级 → 必须返回 `403`；
2. **抗跨站 WebSocket 劫持 (CSWSH)**：来自任意 `https://` / `http://` / 空 Origin 的请求 → 必须返回 `403`；
3. **防密钥泄露与爆破**：拒绝 URL Query 参数（`400`）、校验 `CHROME_MCP_EXTENSION_ID` 严格绑定、拒绝错误首帧 Token（`4003`）；
4. **危险协议硬拦截**：阻断 `javascript:`、`file://`、`chrome://`、`chrome-extension://`、`data:`、`about:`；
5. **端到端 MCP JSON-RPC 2.0**：验证 `initialize`、`tools/list`、`browser_fill_form`、`browser_screenshot` 图像块返回；
6. **源码级静态安全审计**：断言 `package.json` 零依赖、`manifest_version === 3`、零高危权限、真实 PNG 图标像素精确匹配、全源码零动态代码求值与零 `child_process`。

---

## 🤝 Contributors & 致谢

本项目由 **AIFansX（Net.Coffee）** 开源发起，特别感谢以下生态与智能体平台在架构设计、安全审计与工程协同中的贡献与支持：

<div align="center">

| Contributor / Ecosystem | Role |
| :---: | :--- |
| **AIFansX · Net.Coffee** | 项目发起人、安全需求定义与开源维护（反重力 Net.Coffee 拓展） |
| **Google** | Chrome Manifest V3 平台、Web 安全标准与开放开发者生态 |
| **Gemini** | 多模态推理与代码安全审计模型支持 |
| **Antigravity（反重力）** | 核心架构设计、零依赖 MCP 服务端实现、安全自检与双语文档共创 |

</div>

---

## 📄 开源协议

本项目基于 [MIT License](LICENSE) 开源，欢迎 Star、Fork、提交 Security Audit Issue 与 PR！
