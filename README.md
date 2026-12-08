<div align="center">

<p>
  <img src="docs/assets/banner.svg" alt="Antigravity-Chrome — 反重力 Net.Coffee 拓展版" width="100%" />
</p>

<h3>反重力 Net.Coffee 拓展版 · 安全可控的本地真实 Chrome AI 控制器</h3>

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
  <a href="#-项目简介">项目简介</a> ·
  <a href="#-3-分钟完整安装与接入教程">安装教程</a> ·
  <a href="#-核心痛点与精准定位">痛点</a> ·
  <a href="#-代码安全性为什么禁得起逐行审计">代码安全</a> ·
  <a href="#-项目稳定性设计告别掉线与失控">工程稳定</a> ·
  <a href="#-全部-20-个结构化-mcp-工具">20 个工具</a> ·
  <a href="#-contributors--致谢">Contributors</a>
</p>

</div>

---

## ✨ 项目简介

**Antigravity-Chrome（反重力 Net.Coffee 拓展版）** 让 **Antigravity（反重力）**、**Gemini**、**Codex**、**Claude Desktop**、**Cursor** 等 MCP 智能体安全连接你正在使用的本地 Google Chrome——支持标签页管理、交互元素快照、截图、表单填写与自动登录，并提供侧边栏一键急停与本地脱敏审计。

<p align="center">
  <img src="docs/assets/sidepanel-preview.svg" alt="Antigravity-Chrome 侧边栏控制台与页面操作角标预览" width="100%" />
</p>
<p align="center"><sub>可视化控制台预览：顶部红色一键急停 · 三档安全模式 · 域名黑名单 · 密码自动脱敏日志 · 网页右上角透明操作角标</sub></p>

---

## 🚀 3 分钟完整安装与接入教程

### 环境要求
- **Google Chrome**（或 Chromium / Edge / Brave，支持 Manifest V3 Side Panel）
- **Node.js ≥ 20.0.0**（无需执行 `npm install`，零外部依赖）

### 第 1 步：下载项目文件（含 Chrome 拓展，两种方式任选其一）

#### 方式 A：直接下载压缩包（推荐新手，无需安装 Git）

1. **一键直接下载**：点击 **[下载 Antigravity-Chrome.zip](https://github.com/AIFansX/Antigravity-Chrome/archive/refs/heads/main.zip)**（或点击本页面右上角绿色 **`<> Code`** 按钮 → **`Download ZIP`**）；
2. **解压到固定目录**（建议放到长期不会移动或删除的位置）：
   - Windows：`D:\Antigravity-Chrome`
   - macOS / Linux：`~/Antigravity-Chrome`
   > 💡 解压后若文件夹名为 `Antigravity-Chrome-main`，可顺手重命名为 `Antigravity-Chrome`；**请勿留在临时目录或事后删除**，因为 Chrome 会直接从这里加载拓展。

#### 方式 B：使用 Git 克隆（适合开发者）

```bash
git clone https://github.com/AIFansX/Antigravity-Chrome.git
cd Antigravity-Chrome
```

### 第 2 步：在 Chrome 中加载「反重力 Net.Coffee 拓展版」

1. 打开 Chrome，地址栏输入 **`chrome://extensions/`** 并回车；
2. 开启右上角 **开发者模式（Developer mode）**；
3. 点击左上角 **加载已解压的扩展程序（Load unpacked）**，选择本项目中的 **`extension`** 文件夹；
4. 点击工具栏拼图图标，将 **Antigravity-Chrome · 反重力 Net.Coffee 拓展版** 固定（Pin）到工具栏；
5. 点击图标打开右侧边栏，点击 **复制** 获取本机专属的 32 位 **扩展 ID（Extension ID）**。

### 第 3 步：生成本机配对密钥（Pairing Token）

这串密钥相当于你电脑和 Chrome 插件之间的**专属连接密码**，只保存在你自己的电脑上。

1. 打开刚刚解压好的 `Antigravity-Chrome` 文件夹；
2. 在该文件夹里打开终端：
   - **Windows**：点击文件夹顶部地址栏，输入 `cmd` 后按回车；
   - **macOS**：右键点击该文件夹 → 选择「新建位于文件夹位置的终端窗口」；
3. 在弹出的窗口中粘贴下面这行命令并按回车：

```bash
node server/index.mjs --print-token
```

4. 屏幕上会打印出一串 **64 位随机字符**（如 `a3f9c2...`），**复制保存好**，第 5 步粘贴到 Chrome 侧边栏即可配对。

> 💡 密钥会自动以仅当前用户可读权限（`0600`）保存在本机 `~/.antigravity-chrome/pairing-token`，**请勿截图公开**；若不慎泄露，随时运行 `node server/index.mjs --rotate-token` 即可一键换新并作废旧密钥。

### 第 4 步：接入 Antigravity（反重力）或其他 MCP 客户端

#### 🟣 Antigravity（反重力）配置（推荐）

编辑 `~/.gemini/config/mcp_config.json`（Windows 为 `C:\Users\<你的用户名>\.gemini\config\mcp_config.json`）：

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

> 💡 Windows 路径在 JSON 中请使用正斜杠 `/`；若在 `env` 中额外传入 `"CHROME_MCP_TOKEN": "<至少16位随机密钥>"`，服务端纯内存运行，完全不读写磁盘密钥文件。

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

### 第 5 步：侧边栏配对并开始控制

1. 在 Antigravity 中刷新 MCP Servers（或重启客户端）；
2. 点击 Chrome 工具栏的 **Antigravity-Chrome** 图标打开右侧边栏（右上角可一键切换 **中文 / EN**）；
3. 粘贴第 3 步生成的 **Pairing Token** → 点击 **连接本机 MCP**；
4. 顶部状态灯变绿显示 **「已连接」**（图标亮起绿色 `ON`）即可使用！

---

## 🎯 核心痛点与精准定位

- **实际情况**：Antigravity 客户端本身自带一个独立隔离的内置浏览器，适合无状态的网页搜索与常规测试，但默认无法直接接管并复用你电脑上日常正在使用的主力 Google Chrome（里面保存了企业 SSO、公司内网后台、云控制台、常用 SaaS 的长期登录态与工作标签页）。
- **行业痛点**：如果想让 AI 操作真实 Chrome，传统方案往往走向高危极端——要么手动开启裸奔的 `--remote-debugging-port` 调试口，要么安装默认开放全盘读写、无限制 Shell、无签名后台静默热更新以及第三方免费公网穿透的全权工具，给主力机带来极大的安全与失控隐患。
- **我们的精准定位**：**Antigravity-Chrome（反重力 Net.Coffee 拓展版）** 精准补齐了 **「安全复用本机真实主力 Chrome 登录态」** 这一刚需空白——在零侵入启动参数、绝不触碰主机 OS、零外部依赖的前提下，把真实浏览器控制权交还给用户掌控。

| 对比维度 | 内置隔离浏览器 | 传统远程 / CDP 全权方案 | **Antigravity-Chrome** |
| :--- | :---: | :---: | :---: |
| **复用主力 Chrome 登录态** | ✕ 独立沙箱 | ✓ | **✓ 原生直连** |
| **免开 `--remote-debugging-port`** | ✓ | ✕ 常需改启动项 | **✓ 装完插件即用** |
| **主机安全边界** | ✓ | ✕ 暴露 Shell / 全盘 | **✓ 仅限浏览器 HTTP(S)** |
| **人工即时止损** | 一般 | ✕ 难实时中断 | **✓ 一键急停 + 三档模式 + 黑名单** |

---

## 🛡 代码安全性：为什么禁得起逐行审计？

安全不是写在 README 里的口号，而是写死在代码与自动化攻击测试里的**硬性不变量（Hard Invariants）**。

<p align="center">
  <img src="docs/assets/architecture.svg" alt="Antigravity-Chrome 四层纵深安全架构图" width="100%" />
</p>

### 1. 零第三方运行时依赖（供应链免疫）
打开 [package.json](package.json) 即可看到：`dependencies` 字段**完全为空**。  
无论是 JSON-RPC 2.0 MCP 服务端（[server/index.mjs](server/index.mjs)），还是 RFC 6455 原生 WebSocket 桥接层（[server/ws-bridge.mjs](server/ws-bridge.mjs)），抑或是 PNG 图标生成器（[scripts/generate-icons.mjs](scripts/generate-icons.mjs)），**100% 基于 Node.js 原生标准库手写**，无需执行 `npm install`，彻底免疫第三方包投毒、后门依赖与隐蔽 `postinstall` 脚本。

### 2. 绝不破坏计算机（严格浏览器沙箱边界）
- **零主机执行面**：全仓库业务代码**绝不引入 `child_process`**，没有 Shell、没有 PowerShell、没有本地文件写入、没有注册表/系统服务修改、没有进程查杀。
- **零公网暴露与零遥测**：MCP 走纯 `stdio` 管道（随 Antigravity 启停自动生灭）；WebSocket 严格绑定 `127.0.0.1`（绝不监听 `0.0.0.0`），拓展 `content_security_policy` 显式锁定 `connect-src ws://127.0.0.1:* ws://localhost:*`，**从浏览器内核层面禁止向任何外部域名发起网络连接**。
- **零自动热更新**：绝不在后台静默拉取远程无签名补丁——你审查的源码就是你本机运行的全部代码。

### 3. 抗 DNS Rebinding 与跨站 WebSocket 劫持（CSWSH）
本机回环服务最容易被恶意网页跨站攻击，我们在 [server/ws-bridge.mjs](server/ws-bridge.mjs) 握手层实施**四重阻断**：
1. **严格校验 `Host` 头**：仅允许 `127.0.0.1:<port>` 或 `localhost:<port>`，彻底阻断 DNS Rebinding；
2. **严格校验 `Origin` 头**：仅允许 `^chrome-extension://[a-p]{32}$`，直接拒绝所有 `http://` / `https://` 网页连接；配置 `CHROME_MCP_EXTENSION_ID` 后更可**精确锁定到你本机唯一扩展 ID**；
3. **禁止 URL Query 传密钥**：`/bridge?token=...` 直接返回 HTTP `400`，防止密钥泄露到日志或代理；
4. **首帧 256-bit Pairing Token + 5 秒超时**：连接后必须首帧发送 64 位随机十六进制密钥，服务端使用 `crypto.timingSafeEqual` 恒定时间比对，失败或超时立即强制断开。

### 4. 最小权限 Manifest V3 & 零任意脚本执行
- **绝不申请高危权限**：[extension/manifest.json](extension/manifest.json) 仅申请 `tabs`、`scripting`、`storage`、`sidePanel`、`alarms`，**绝不申请 `debugger`、`cookies`、`downloads`、`history`、`bookmarks`、`nativeMessaging`、`userScripts`、`management`**。
- **零动态代码求值**：不提供 `browser_eval`，全仓库无 `eval()` / `new Function()`。所有页面操控全部基于 [dom-actions.js](extension/background/dom-actions.js) 中预定义的固定参数化 DOM 原语。
- **双层危险协议拦截**：服务端与扩展均硬编码阻断 `chrome://`、`chrome-extension://`、`edge://`、`file://`、`javascript:`、`data:`、`about:`、`blob:`。
- **密码双层保护**：`browser_snapshot` **永不回显密码框明文**（仅返回 `masked: true` 与 `valueLength`）；本地审计日志结合 DOM 返回的 `isPassword` 标志，**即使按 `ref` 输入密码也 100% 自动脱敏为 `•••••• (password)`**，绝不落盘明文密码。

> 完整威胁模型与审计清单请参阅 [SECURITY.md](SECURITY.md)。

---

## ⚡ 项目稳定性设计：告别掉线与失控

很多开源 Chrome Manifest V3 自动化插件用一会儿就“断联、点不中、表单填不上、AI 卡死”。本项目针对 MV3 与现代前端应用做了 5 项专项工程稳定性加固：

| 常见顽疾 | Antigravity-Chrome 的工程解决方案 |
| :--- | :--- |
| **MV3 Service Worker 30 秒休眠掉线** | **四重保活与自愈机制**：20 秒 WebSocket 心跳 Ping + `chrome.alarms` 0.5 分钟重连看门狗 + Side Panel 活跃 Keepalive Port + `chrome.runtime.onStartup` 随 Chrome 启动自动重连。 |
| **SW 重启后 UI 显示“假在线”** | 所有配置持久化于 `chrome.storage.local`，会话状态存入 `chrome.storage.session`；每次唤醒自动与真实 `socket.readyState` 强一致对账并刷新工具栏角标（`ON` / `STOP` / `...`）。 |
| **React / Vue / Angular 受控登录框填值无效** | `browser_type` 与 `browser_fill_form` 不直接粗暴改 `el.value`，而是调用 `HTMLInputElement.prototype` 原生 value setter 并完整派发 `focus` → `InputEvent('input')` → `change` → 表单 `requestSubmit()`，原生兼容主流 SPA 框架。 |
| **动态页面元素找不到 / Shadow DOM 点不到** | `browser_snapshot` 自动穿透开放 `Shadow DOM`，过滤不可见元素并为每个可交互节点打上确定性 `data-mcp-pilot-ref="eN"` 标签，结合 `aria-label` / `<label for>` / `placeholder` 提取精准语义，显著减少 AI 点错或幻觉。 |
| **页面卡死导致整个 AI 对话挂起** | **全链路防御性超时与资源封顶**：单次工具调用内置 30s/45s 超时保护；RFC 6455 帧解析器严格支持分片帧与 16MB 单帧上限（防 OOM）；WebSocket 断开或触发急停瞬间立即 reject 全部挂起请求，绝不死锁。 |

---

## 📦 拓展目录与仓库结构

本仓库已直接包含完整可读的 **Chrome Manifest V3 拓展文件（`extension/` 目录，含精确 16×16 / 48×48 / 128×128 PNG 图标）** 与 **零依赖本地 MCP 服务端（`server/` 目录）**，无需构建编译，下载即可加载：

```text
Antigravity-Chrome/
├── extension/                       # 🧩 Chrome Manifest V3 拓展目录（加载解压拓展时直接选此目录！）
│   ├── manifest.json                #    MV3 清单（反重力 Net.Coffee 拓展版 · 最小权限 · 严格 CSP）
│   ├── icons/                       #    精确尺寸 PNG 图标（16x16 / 48x48 / 128x128）
│   ├── background/
│   │   ├── service-worker.js        #    MV3 后台服务：回环 WS、保活看门狗、安全护栏、脱敏审计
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
│   └── security-and-protocol.test.mjs # ✅ 自动化攻击模拟 + MCP 协议端到端 + MV3 静态审计测试
├── scripts/
│   └── generate-icons.mjs           #    纯 Node.js 可复现 PNG 图标生成脚本
├── docs/
│   ├── README_EN.md                 #    完整英文文档
│   └── assets/                      #    矢量 Banner、架构图、侧边栏预览图（全 SVG 可审计）
├── SECURITY.md                      #    安全架构与审计白皮书
└── CHROMEWEBSTORE.md                #    Chrome Web Store 提审元数据与权限说明
```

---

## 🧰 全部 20 个结构化 MCP 工具

> 所有工具均采用强类型参数化设计，**零 `eval` / 零任意脚本执行**；涉及密码的字段永不回显且日志自动脱敏。

#### 📑 状态与标签页（5）

| 工具 | 说明 | 类型 |
| :--- | :--- | :---: |
| `browser_status` | 查询连接状态、权限模式、急停状态与活动标签页 | 只读 |
| `browser_list_tabs` | 列出所有标签页，自动标注黑名单与受保护系统页 | 只读 |
| `browser_open_tab` | 新建标签页并打开 `http(s)://` 网址 | 交互 |
| `browser_switch_tab` | 切换到指定标签页并置前窗口（受黑名单保护） | 交互 |
| `browser_close_tab` | 关闭指定标签页（受黑名单保护） | 交互 |

#### 🧭 页面导航（4）

| 工具 | 说明 | 类型 |
| :--- | :--- | :---: |
| `browser_navigate` | 导航至目标 `http(s)://` 网址并等待加载完成 | 交互 |
| `browser_go_back` | 浏览器后退 | 交互 |
| `browser_go_forward` | 浏览器前进 | 交互 |
| `browser_reload` | 刷新当前页面（可选跳过缓存） | 交互 |

#### 👁 多模态感知（3）

| 工具 | 说明 | 类型 |
| :--- | :--- | :---: |
| `browser_snapshot` | 生成交互元素树并分配 `e1, e2...` 引用（穿透开放 Shadow DOM，密码框不回显明文） | 只读 |
| `browser_read_page` | 提取页面标题与干净正文文本（支持分页） | 只读 |
| `browser_screenshot` | 截取当前可见标签页，返回原生 MCP PNG/JPEG 图像 | 只读 |

#### 🖱 交互与自动登录（8）

| 工具 | 说明 | 类型 |
| :--- | :--- | :---: |
| `browser_click` | 按 `ref` 或选择器点击元素（自动滚动、派发完整 Pointer/Mouse 事件） | 交互 |
| `browser_type` | 向输入框/密码框/富文本输入文本（兼容 React/Vue/Angular，密码自动脱敏） | 交互 |
| `browser_fill_form` | 一键批量填表与自动登录（文本、密码、复选框、单选、下拉框 + 提交） | 交互 |
| `browser_select` | 按值或显示文案选择 `<select>` 下拉项 | 交互 |
| `browser_press_key` | 派发键盘按键与修饰键（`Enter` / `Tab` / `Escape` 等） | 交互 |
| `browser_hover` | 鼠标悬停触发下拉菜单或 Tooltip | 只读 |
| `browser_scroll` | 按方向/像素滚动页面，或滚动指定元素至视口 | 只读 |
| `browser_wait_for` | 等待文字出现/消失、选择器就绪或固定延时 | 只读 |

---

## 🧪 本地一键安全自检

无需安装任何第三方测试框架，直接运行原生测试套件即可复现全部攻击拦截与协议测试：

```bash
npm test
```

> 每次推送都会触发 GitHub Actions [Security & Protocol CI](https://github.com/AIFansX/Antigravity-Chrome/actions/workflows/ci.yml) 自动校验：DNS Rebinding 拦截、跨站 Origin 阻断、错误 Token 断开、危险协议阻断、MCP 端到端调用，以及零依赖 / 零 `eval` / 零 `child_process` / 精确 PNG 尺寸静态审计。

---

## 🤝 Contributors & 致谢

感谢以下生态与智能体平台在架构设计、安全审计与工程协同中的贡献与支持：

<div align="center">

| Contributor / Ecosystem | Role |
| :---: | :--- |
| **AIFansX** | 项目发起人、安全需求定义与开源维护（反重力 Net.Coffee 拓展版） |
| **Google** | Chrome Manifest V3 平台、Web 安全标准与开放开发者生态 |
| **Gemini** | 多模态推理与代码安全审计模型支持 |
| **Antigravity（反重力）** | 核心架构设计、零依赖 MCP 服务端实现、自动化安全测试与双语文档共创 |

</div>

---

## 📄 开源协议

本项目基于 [MIT License](LICENSE) 开源（社区独立项目，非 Google 官方产品），欢迎 Star、Fork、安全审计反馈与 PR！
