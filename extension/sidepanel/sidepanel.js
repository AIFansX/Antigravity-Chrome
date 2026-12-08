/**
 * Antigravity-Chrome (Antigravity Net.Coffee Extension) — Side Panel Controller
 * Pure event-driven bilingual UI (zh / en), zero inline scripts, strict CSP compliant.
 */

const keepalivePort = chrome.runtime.connect({ name: "sidepanel-keepalive" });
keepalivePort.onDisconnect.addListener(() => {});

const I18N = {
  zh: {
    sub: "反重力 Net.Coffee 优化版 · 仅本机回环",
    langBtn: "EN",
    statusOnline: "已连接",
    statusConnecting: "连接中...",
    statusOffline: "未连接",
    statusStopped: "已急停",
    kill: "一键急停（立即切断 AI 控制）",
    releaseKill: "解除急停状态",
    qsTitle: "连接成功！马上试一试",
    qsDesc: "返回反重力客户端，直接输入下面这句话即可看到效果：",
    qsPrompt: "你现在试着控制我Chrome浏览器，打开ip.net.coffee，看看我有哪些出口IP，以及延迟情况。",
    qsCopy: "一键复制示例提示词",
    qsCopied: "✓ 已复制！去反重力粘贴发送",
    qsShowAgain: "✦ 查看新手体验提示词",
    approvalTitle: "待人工审批操作",
    approvalBadge: "需确认",
    approve: "允许执行",
    deny: "拒绝",
    secConn: "本机 MCP 配对连接",
    port: "回环端口",
    extId: "扩展 ID（可选绑定）",
    copy: "复制",
    copied: "已复制",
    token: "配对密钥（Pairing Token）",
    tokenStepPending: "必填 · 第 1 步",
    tokenStepDone: "✓ 已配对认证",
    tokenHintPrefix: "粘贴反重力给你的 64 位配对密钥（或运行 ",
    tokenHintSuffix: " 获取）",
    tokenPlaceholder: "在此粘贴 64 位 Pairing Token...",
    show: "显示",
    hide: "隐藏",
    autoConnect: "断线时自动尝试重连本机 MCP",
    connect: "连接本机 MCP",
    disconnect: "断开连接",
    secGuard: "自动化体验与安全护栏",
    guardBadge: "MV3 沙箱",
    mode: "控制权限模式",
    modeFull: "完全控制（允许点击、输入、自动登录与标签管理）",
    modeConfirm: "操作前审批（读页免审批，点击/输入/导航需人工点允许）",
    modeReadonly: "只读观察（仅允许读页、快照与截图，禁止交互）",
    tabGroup: "自动归入「Antigravity」专属标签组",
    hud: "操作页面时显示光晕边框与顶部停止横幅（按 Esc 急停）",
    paymentGuard: "内置支付与收银台保护（默认拦截网银/收银台路由）",
    denylist: "域名黑名单（每行一个域名，禁止 AI 访问与操作）",
    savePolicy: "保存安全策略",
    saved: "✓ 已保存",
    secAudit: "本地审计日志（密码自动脱敏）",
    exportLogs: "导出",
    clearLogs: "清空",
    emptyLogs: "暂无调用记录。AI 每次操作都会在此留痕。",
    footer: "安全硬边界：零 Shell · 零文件写入 · 零动态求值 · 零公网穿透 · 零自动热更新",
  },
  en: {
    sub: "Antigravity Net.Coffee Extension · Loopback Only",
    langBtn: "中文",
    statusOnline: "Connected",
    statusConnecting: "Connecting...",
    statusOffline: "Disconnected",
    statusStopped: "Kill Switch",
    kill: "KILL SWITCH — Cut AI Control Immediately",
    releaseKill: "Release Kill Switch",
    qsTitle: "Connected! Try Your First Command",
    qsDesc: "Return to Antigravity and paste this prompt to see it in action:",
    qsPrompt: "Now try controlling my Chrome browser, open ip.net.coffee, and check my exit IPs and latency.",
    qsCopy: "Copy Sample Prompt",
    qsCopied: "✓ Copied! Paste into Antigravity",
    qsShowAgain: "✦ Show Quick-Try Prompt",
    approvalTitle: "Action Approval Required",
    approvalBadge: "Confirm",
    approve: "Approve",
    deny: "Deny",
    secConn: "Local MCP Pairing",
    port: "Loopback Port",
    extId: "Extension ID (Optional Pin)",
    copy: "Copy",
    copied: "Copied",
    token: "Pairing Token",
    tokenStepPending: "Required · Step 1",
    tokenStepDone: "✓ Paired",
    tokenHintPrefix: "Paste your 64-char token from Antigravity (or run ",
    tokenHintSuffix: ")",
    tokenPlaceholder: "Paste 64-char Pairing Token here...",
    show: "Show",
    hide: "Hide",
    autoConnect: "Auto-reconnect to local MCP server",
    connect: "Connect Local MCP",
    disconnect: "Disconnect",
    secGuard: "Automation UX & Safety Guardrails",
    guardBadge: "MV3 Sandbox",
    mode: "Permission Mode",
    modeFull: "Full Control (click, type, auto-login, tabs)",
    modeConfirm: "Confirm Before Action (human approval for writes/nav)",
    modeReadonly: "Read-Only (snapshot, read page, screenshot only)",
    tabGroup: 'Auto-group tabs into "Antigravity" tab group',
    hud: "Show glowing border & top Stop banner (press Esc to abort)",
    paymentGuard: "Built-in payment & checkout guard (blocks banks & /checkout)",
    denylist: "Domain Denylist (one domain per line, strictly blocked)",
    savePolicy: "Save Safety Policy",
    saved: "✓ Saved",
    secAudit: "Local Audit Log (Passwords Redacted)",
    exportLogs: "Export",
    clearLogs: "Clear",
    emptyLogs: "No tool calls yet. Every AI action is logged locally here.",
    footer: "Hard boundaries: Zero Shell · Zero File Write · Zero Eval · Zero Tunnels · Zero Auto-Update",
  },
};

const els = {
  header: document.getElementById("app-header"),
  brandSub: document.getElementById("brand-sub"),
  btnLang: document.getElementById("btn-lang"),
  statusPill: document.getElementById("status-pill"),
  statusText: document.getElementById("status-text"),
  btnKill: document.getElementById("btn-kill"),
  lblKillText: document.getElementById("lbl-kill-text"),
  btnReleaseKill: document.getElementById("btn-release-kill"),
  lblReleaseText: document.getElementById("lbl-release-text"),
  quickstartCard: document.getElementById("quickstart-card"),
  lblQsTitle: document.getElementById("lbl-qs-title"),
  lblQsDesc: document.getElementById("lbl-qs-desc"),
  qsPromptBox: document.getElementById("qs-prompt-box"),
  btnCopyPrompt: document.getElementById("btn-copy-prompt"),
  btnDismissQs: document.getElementById("btn-dismiss-qs"),
  btnShowQs: document.getElementById("btn-show-qs"),
  approvalCard: document.getElementById("approval-card"),
  lblApprovalTitle: document.getElementById("lbl-approval-title"),
  lblApprovalBadge: document.getElementById("lbl-approval-badge"),
  approvalTool: document.getElementById("approval-tool"),
  approvalUrl: document.getElementById("approval-url"),
  btnApprove: document.getElementById("btn-approve"),
  btnDeny: document.getElementById("btn-deny"),
  secConn: document.getElementById("sec-conn"),
  tokenSpotlight: document.getElementById("token-spotlight"),
  badgeTokenStep: document.getElementById("badge-token-step"),
  lblTokenHint: document.getElementById("lbl-token-hint"),
  lblPort: document.getElementById("lbl-port"),
  lblExtId: document.getElementById("lbl-ext-id"),
  lblToken: document.getElementById("lbl-token"),
  lblAutoconnect: document.getElementById("lbl-autoconnect"),
  inputPort: document.getElementById("input-port"),
  inputExtId: document.getElementById("input-ext-id"),
  btnCopyExtId: document.getElementById("btn-copy-ext-id"),
  inputToken: document.getElementById("input-token"),
  btnToggleToken: document.getElementById("btn-toggle-token"),
  chkAutoconnect: document.getElementById("chk-autoconnect"),
  connError: document.getElementById("conn-error"),
  btnConnect: document.getElementById("btn-connect"),
  btnDisconnect: document.getElementById("btn-disconnect"),
  secGuard: document.getElementById("sec-guard"),
  badgeGuard: document.getElementById("badge-guard"),
  lblMode: document.getElementById("lbl-mode"),
  lblTabGroup: document.getElementById("lbl-tabgroup"),
  lblHud: document.getElementById("lbl-hud"),
  lblPaymentGuard: document.getElementById("lbl-payment-guard"),
  lblDenylist: document.getElementById("lbl-denylist"),
  selectMode: document.getElementById("select-mode"),
  chkTabGroup: document.getElementById("chk-tabgroup"),
  chkHud: document.getElementById("chk-hud"),
  chkPaymentGuard: document.getElementById("chk-payment-guard"),
  textareaDenylist: document.getElementById("textarea-denylist"),
  btnSavePolicy: document.getElementById("btn-save-policy"),
  policySaved: document.getElementById("policy-saved"),
  secAudit: document.getElementById("sec-audit"),
  btnExportLogs: document.getElementById("btn-export-logs"),
  btnClearLogs: document.getElementById("btn-clear-logs"),
  auditList: document.getElementById("audit-list"),
  footerText: document.getElementById("footer-text"),
};

let currentApprovalId = null;
let latestLogs = [];
let latestStatePayload = null;
let initializedForm = false;
let wasConnected = false;
let dismissedQuickstart = false;
let activeLang = navigator.language?.toLowerCase().startsWith("zh") ? "zh" : "en";

function t(key) {
  return (I18N[activeLang] || I18N.zh)[key] || key;
}

function renderTokenHint() {
  els.lblTokenHint.textContent = "";
  const prefix = document.createTextNode(t("tokenHintPrefix"));
  const code = document.createElement("code");
  code.textContent = "--print-token";
  const suffix = document.createTextNode(t("tokenHintSuffix"));
  els.lblTokenHint.append(prefix, code, suffix);
}

function applyLanguage() {
  document.documentElement.lang = activeLang === "zh" ? "zh-CN" : "en";
  els.brandSub.textContent = t("sub");
  els.btnLang.textContent = t("langBtn");
  els.lblKillText.textContent = t("kill");
  els.lblReleaseText.textContent = t("releaseKill");
  els.lblQsTitle.textContent = t("qsTitle");
  els.lblQsDesc.textContent = t("qsDesc");
  els.qsPromptBox.textContent = t("qsPrompt");
  els.btnCopyPrompt.textContent = t("qsCopy");
  els.btnShowQs.textContent = t("qsShowAgain");
  els.lblApprovalTitle.textContent = t("approvalTitle");
  els.lblApprovalBadge.textContent = t("approvalBadge");
  els.btnApprove.textContent = t("approve");
  els.btnDeny.textContent = t("deny");
  els.secConn.textContent = t("secConn");
  els.lblPort.textContent = t("port");
  els.lblExtId.textContent = t("extId");
  els.btnCopyExtId.textContent = t("copy");
  els.lblToken.textContent = t("token");
  renderTokenHint();
  els.inputToken.placeholder = t("tokenPlaceholder");
  els.btnToggleToken.textContent = els.inputToken.type === "password" ? t("show") : t("hide");
  els.lblAutoconnect.textContent = t("autoConnect");
  els.btnConnect.textContent = t("connect");
  els.btnDisconnect.textContent = t("disconnect");
  els.secGuard.textContent = t("secGuard");
  els.badgeGuard.textContent = t("guardBadge");
  els.lblMode.textContent = t("mode");
  els.selectMode.options[0].textContent = t("modeFull");
  els.selectMode.options[1].textContent = t("modeConfirm");
  els.selectMode.options[2].textContent = t("modeReadonly");
  els.lblTabGroup.textContent = t("tabGroup");
  els.lblHud.textContent = t("hud");
  els.lblPaymentGuard.textContent = t("paymentGuard");
  els.lblDenylist.textContent = t("denylist");
  els.btnSavePolicy.textContent = t("savePolicy");
  els.secAudit.textContent = t("secAudit");
  els.btnExportLogs.textContent = t("exportLogs");
  els.btnClearLogs.textContent = t("clearLogs");
  els.footerText.textContent = t("footer");
}

async function sendBg(message) {
  return await chrome.runtime.sendMessage(message);
}

function showError(msg) {
  if (!msg) {
    els.connError.textContent = "";
    els.connError.classList.add("hidden");
    return;
  }
  els.connError.textContent = String(msg);
  els.connError.classList.remove("hidden");
}

function updateTokenSpotlight(connected) {
  els.tokenSpotlight.classList.remove("token-spotlight--attention", "token-spotlight--verified");
  els.badgeTokenStep.classList.remove("is-done");
  if (connected) {
    els.tokenSpotlight.classList.add("token-spotlight--verified");
    els.badgeTokenStep.classList.add("is-done");
    els.badgeTokenStep.textContent = t("tokenStepDone");
  } else {
    els.tokenSpotlight.classList.add("token-spotlight--attention");
    els.badgeTokenStep.textContent = t("tokenStepPending");
  }
}

function renderAuditLogs(logs = []) {
  latestLogs = logs;
  els.auditList.textContent = "";
  if (logs.length === 0) {
    const empty = document.createElement("li");
    empty.className = "audit-item muted";
    empty.textContent = t("emptyLogs");
    els.auditList.appendChild(empty);
    return;
  }

  for (const item of logs) {
    const li = document.createElement("li");
    li.className = `audit-item ${item.ok ? "is-ok" : "is-err"}`;

    const top = document.createElement("div");
    top.className = "audit-top";

    const left = document.createElement("span");
    left.className = item.ok ? "audit-ok" : "audit-err";
    left.textContent = `${item.ok ? "OK" : "ERR"} · ${item.tool}`;

    const right = document.createElement("span");
    right.className = "muted";
    const timeStr = item.time ? new Date(item.time).toLocaleTimeString() : "";
    right.textContent = item.durationMs != null ? `${timeStr} (${item.durationMs}ms)` : timeStr;

    top.append(left, right);
    li.appendChild(top);

    const detail = document.createElement("div");
    detail.className = "audit-detail";
    if (item.error) {
      detail.textContent = item.error;
    } else if (item.url) {
      detail.textContent = `${item.url} ${JSON.stringify(item.args || {})}`;
    } else {
      detail.textContent = JSON.stringify(item.args || {});
    }
    li.appendChild(detail);

    els.auditList.appendChild(li);
  }
}

function renderState(payload) {
  latestStatePayload = payload;
  const { settings, runtimeState, auditLogs, extensionId } = payload;

  if (extensionId) {
    els.inputExtId.value = extensionId;
  }

  if (settings && settings.dismissedQuickstart !== undefined) {
    dismissedQuickstart = Boolean(settings.dismissedQuickstart);
  }

  if (!initializedForm && settings) {
    initializedForm = true;
    if (settings.uiLang === "zh" || settings.uiLang === "en") {
      activeLang = settings.uiLang;
    }
    applyLanguage();
    els.inputPort.value = String(settings.port || 18765);
    if (typeof settings.token === "string") {
      els.inputToken.value = settings.token;
    }
    els.chkAutoconnect.checked = Boolean(settings.autoConnect);
    els.selectMode.value = settings.permissionMode || "full";
    els.chkTabGroup.checked = settings.autoTabGroup !== false;
    els.chkHud.checked = settings.showHud !== false;
    els.chkPaymentGuard.checked = settings.protectPaymentPages !== false;
    els.textareaDenylist.value = Array.isArray(settings.denylist) ? settings.denylist.join("\n") : "";
  }

  const rs = runtimeState || {};
  const isNowConnected = Boolean(rs.connected && !rs.killSwitchActive);

  els.statusPill.classList.remove("status-online", "status-connecting", "status-offline", "status-stopped");
  els.header.classList.toggle("is-connected", isNowConnected);

  if (isNowConnected && !wasConnected) {
    els.header.classList.remove("just-connected");
    void els.header.offsetWidth;
    els.header.classList.add("just-connected");
  }
  wasConnected = isNowConnected;

  if (rs.killSwitchActive) {
    els.statusPill.classList.add("status-stopped");
    els.statusText.textContent = t("statusStopped");
    els.btnKill.classList.add("hidden");
    els.btnReleaseKill.classList.remove("hidden");
  } else if (rs.connected) {
    els.statusPill.classList.add("status-online");
    els.statusText.textContent = t("statusOnline");
    els.btnKill.classList.remove("hidden");
    els.btnReleaseKill.classList.add("hidden");
  } else if (rs.connecting) {
    els.statusPill.classList.add("status-connecting");
    els.statusText.textContent = t("statusConnecting");
    els.btnKill.classList.remove("hidden");
    els.btnReleaseKill.classList.add("hidden");
  } else {
    els.statusPill.classList.add("status-offline");
    els.statusText.textContent = t("statusOffline");
    els.btnKill.classList.remove("hidden");
    els.btnReleaseKill.classList.add("hidden");
  }

  updateTokenSpotlight(isNowConnected);

  if (isNowConnected) {
    els.btnConnect.classList.add("hidden");
    els.btnDisconnect.classList.remove("hidden");
    els.quickstartCard.classList.toggle("hidden", dismissedQuickstart);
    els.btnShowQs.classList.toggle("hidden", !dismissedQuickstart);
  } else {
    els.btnConnect.classList.remove("hidden");
    els.btnDisconnect.classList.add("hidden");
    els.quickstartCard.classList.add("hidden");
    els.btnShowQs.classList.add("hidden");
  }

  showError(rs.lastError || "");

  if (rs.pendingApproval) {
    currentApprovalId = rs.pendingApproval.id;
    els.approvalTool.textContent = rs.pendingApproval.summary || rs.pendingApproval.tool;
    els.approvalUrl.textContent = rs.pendingApproval.tabUrl || "";
    els.approvalCard.classList.remove("hidden");
  } else {
    currentApprovalId = null;
    els.approvalCard.classList.add("hidden");
  }

  renderAuditLogs(auditLogs || []);
}

els.btnLang.addEventListener("click", async () => {
  activeLang = activeLang === "zh" ? "en" : "zh";
  applyLanguage();
  await sendBg({ type: "SAVE_SETTINGS", payload: { uiLang: activeLang } });
  if (latestStatePayload) renderState(latestStatePayload);
});

els.btnToggleToken.addEventListener("click", () => {
  const isPwd = els.inputToken.type === "password";
  els.inputToken.type = isPwd ? "text" : "password";
  els.btnToggleToken.textContent = isPwd ? t("hide") : t("show");
});

els.btnCopyExtId.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(els.inputExtId.value);
    els.btnCopyExtId.textContent = t("copied");
    setTimeout(() => {
      els.btnCopyExtId.textContent = t("copy");
    }, 1500);
  } catch {}
});

els.btnCopyPrompt.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(t("qsPrompt"));
    els.btnCopyPrompt.textContent = t("qsCopied");
    setTimeout(() => {
      els.btnCopyPrompt.textContent = t("qsCopy");
    }, 2200);
  } catch {}
});

els.btnDismissQs.addEventListener("click", async () => {
  dismissedQuickstart = true;
  els.quickstartCard.classList.add("hidden");
  els.btnShowQs.classList.remove("hidden");
  await sendBg({ type: "SAVE_SETTINGS", payload: { dismissedQuickstart: true } });
});

els.btnShowQs.addEventListener("click", async () => {
  dismissedQuickstart = false;
  els.quickstartCard.classList.remove("hidden");
  els.btnShowQs.classList.add("hidden");
  await sendBg({ type: "SAVE_SETTINGS", payload: { dismissedQuickstart: false } });
});

els.btnConnect.addEventListener("click", async () => {
  showError("");
  const port = Number(els.inputPort.value) || 18765;
  const token = els.inputToken.value.trim();
  const autoConnect = els.chkAutoconnect.checked;
  const res = await sendBg({
    type: "CONNECT",
    payload: { port, token, autoConnect },
  });
  if (!res?.ok && res?.error) {
    showError(res.error);
  }
});

els.btnDisconnect.addEventListener("click", async () => {
  await sendBg({ type: "DISCONNECT" });
});

els.btnKill.addEventListener("click", async () => {
  await sendBg({ type: "KILL_SWITCH" });
});

els.btnReleaseKill.addEventListener("click", async () => {
  await sendBg({ type: "RELEASE_KILL_SWITCH" });
});

els.btnApprove.addEventListener("click", async () => {
  if (!currentApprovalId) return;
  await sendBg({ type: "RESOLVE_APPROVAL", approvalId: currentApprovalId, approved: true });
});

els.btnDeny.addEventListener("click", async () => {
  if (!currentApprovalId) return;
  await sendBg({ type: "RESOLVE_APPROVAL", approvalId: currentApprovalId, approved: false });
});

els.btnSavePolicy.addEventListener("click", async () => {
  const denylist = els.textareaDenylist.value
    .split(/\r?\n/)
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  const res = await sendBg({
    type: "SAVE_SETTINGS",
    payload: {
      permissionMode: els.selectMode.value,
      autoTabGroup: els.chkTabGroup.checked,
      showHud: els.chkHud.checked,
      protectPaymentPages: els.chkPaymentGuard.checked,
      denylist,
      autoConnect: els.chkAutoconnect.checked,
    },
  });
  if (res?.ok) {
    els.policySaved.textContent = t("saved");
    setTimeout(() => {
      els.policySaved.textContent = "";
    }, 1800);
  }
});

els.btnClearLogs.addEventListener("click", async () => {
  await sendBg({ type: "CLEAR_LOGS" });
});

els.btnExportLogs.addEventListener("click", () => {
  const blob = new Blob([JSON.stringify(latestLogs, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `antigravity-chrome-audit-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});

chrome.runtime.onMessage.addListener((message) => {
  if (message?.type === "STATE_UPDATE") {
    renderState(message);
  }
});

applyLanguage();
const initial = await sendBg({ type: "GET_STATE" });
if (initial?.ok) {
  renderState(initial);
}
