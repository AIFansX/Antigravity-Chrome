/**
 * Antigravity-Chrome (Antigravity Net.Coffee Extension) — Side Panel Controller
 * Pure event-driven bilingual UI (zh / en), zero inline scripts, strict CSP compliant.
 */

let uiPort = null;
function connectUiPort() {
  try {
    uiPort = chrome.runtime.connect({ name: "sidepanel-keepalive" });
    uiPort.onDisconnect.addListener(() => {
      uiPort = null;
      setTimeout(() => {
        connectUiPort();
        void hydrateInitialState();
      }, 1000);
    });
  } catch {
    uiPort = null;
  }
}

const I18N = {
  zh: {
    sub: "反重力 Net.Coffee 优化版",
    langBtn: "Switch to English",
    details: "连接设置",
    full: "允许点击、输入、登录与标签管理。",
    confirm: "读取页面免审批，点击、输入与导航需批准。",
    readonly: "仅允许读取页面、快照与截图。",
    auditNote: "密码字段自动脱敏",
    dismiss: "收起提示",
    statusOnline: "已连接",
    statusConnecting: "连接中...",
    statusOffline: "未连接",
    statusStopped: "已急停",
    kill: "急停 AI 控制",
    releaseKill: "解除急停",
    qsTitle: "试试你的第一条指令",
    qsDesc: "复制后，发给已连接的 MCP 客户端。",
    qsPrompt: "你现在试着控制我Chrome浏览器，打开ip.net.coffee，看看我有哪些出口IP，以及延迟情况。",
    qsCopy: "复制提示词",
    qsCopied: "已复制提示词",
    qsShowAgain: "查看示例提示词",
    approvalTitle: "待人工审批操作",
    approvalBadge: "需确认",
    approve: "允许执行",
    deny: "拒绝",
    secConn: "本机 MCP 配对",
    port: "回环端口",
    extId: "扩展 ID（可选绑定）",
    copy: "复制",
    copied: "已复制",
    token: "配对密钥 · Pairing Token",
    tokenStepPending: "第 1 步",
    tokenStepDone: "已配对",
    tokenHintPrefix: "粘贴 64 位密钥，或运行 ",
    tokenHintSuffix: " 获取。",
    tokenPlaceholder: "粘贴 64 位密钥",
    show: "显示",
    hide: "隐藏",
    autoConnect: "断线时自动重连",
    connect: "连接本机 MCP",
    disconnect: "断开连接",
    secGuard: "自动化与安全",
    guardBadge: "Manifest V3",
    mode: "控制权限模式",
    modeFull: "完全控制",
    modeConfirm: "操作前审批",
    modeReadonly: "只读观察",
    tabGroup: "自动归入标签组",
    maxTabs: "AI 标签上限",
    maxTabs1: "1 个",
    maxTabs2: "2 个",
    maxTabs3: "3 个（默认）",
    maxTabs5: "5 个",
    maxTabsUnlimited: "不限制",
    idleClose: "空闲自动关闭",
    idleOff: "关闭（手动）",
    idle5m: "5 分钟",
    idle15m: "15 分钟",
    idle30m: "30 分钟",
    tabCapHint: "超出自动关闭最早 AI 标签",
    tabCapHintUnlimited: "不限制数量 · 可随时一键清理",
    closeAiTabs: "关闭 AI 标签",
    closedAiTabs: "✓ 已关闭 AI 标签",
    bgTabs: "后台打开 AI 标签（不抢当前焦点）",
    hud: "显示操作边框与停止横幅（Esc 急停）",
    paymentGuard: "拦截网银与收银台操作",
    denylist: "域名访问规则（每行一个）",
    domainModeDeny: "黑名单 · 禁止",
    domainModeAllow: "白名单 · 仅允许",
    domainPlaceholderDeny: "bank.example.com\nvault.bitwarden.com",
    domainPlaceholderAllow: "github.com\nlocalhost",
    savePolicy: "保存安全策略",
    saved: "✓ 已保存",
    secAudit: "本地审计日志",
    auditRetention: "自动清理",
    ret1h: "保留 1 小时",
    ret8h: "保留 8 小时",
    ret1d: "保留 1 天",
    ret7d: "保留 7 天",
    ret30d: "保留 30 天",
    retManual: "手动清理",
    auditRetentionSaved: "密码字段自动脱敏 · 已更新自动清理",
    exportLogs: "导出",
    clearLogs: "清空",
    emptyLogs: "暂无调用记录。AI 每次操作都会在此留痕。",
    footer: "安全硬边界：零 Shell · 零文件写入 · 零动态求值 · 零公网穿透 · 零自动热更新",
  },
  en: {
    sub: "反重力 Net.Coffee 优化版",
    langBtn: "切换到中文",
    details: "Connection settings",
    full: "Allow clicks, typing, sign-in and tab management.",
    confirm: "Read freely. Approve clicks, typing and navigation.",
    readonly: "Allow page reads, snapshots and screenshots only.",
    auditNote: "Password fields are redacted.",
    dismiss: "Dismiss prompt",
    statusOnline: "Connected",
    statusConnecting: "Connecting...",
    statusOffline: "Disconnected",
    statusStopped: "Kill Switch",
    kill: "Stop AI control",
    releaseKill: "Release stop",
    qsTitle: "Try your first command",
    qsDesc: "Copy this prompt into your connected MCP client.",
    qsPrompt: "Now try controlling my Chrome browser, open ip.net.coffee, and check my exit IPs and latency.",
    qsCopy: "Copy prompt",
    qsCopied: "Prompt copied",
    qsShowAgain: "Show sample prompt",
    approvalTitle: "Action Approval Required",
    approvalBadge: "Confirm",
    approve: "Approve",
    deny: "Deny",
    secConn: "Local MCP pairing",
    port: "Loopback Port",
    extId: "Extension ID (Optional Pin)",
    copy: "Copy",
    copied: "Copied",
    token: "Pairing Token",
    tokenStepPending: "Step 1",
    tokenStepDone: "Paired",
    tokenHintPrefix: "Paste your 64-character token, or run ",
    tokenHintSuffix: " to get it.",
    tokenPlaceholder: "Paste 64-character token",
    show: "Show",
    hide: "Hide",
    autoConnect: "Reconnect automatically",
    connect: "Connect Local MCP",
    disconnect: "Disconnect",
    secGuard: "Automation & safety",
    guardBadge: "Manifest V3",
    mode: "Permission Mode",
    modeFull: "Full control",
    modeConfirm: "Confirm before actions",
    modeReadonly: "Read only",
    tabGroup: "Group tabs under",
    maxTabs: "Max AI tabs",
    maxTabs1: "1 tab",
    maxTabs2: "2 tabs",
    maxTabs3: "3 tabs (default)",
    maxTabs5: "5 tabs",
    maxTabsUnlimited: "Unlimited",
    idleClose: "Idle auto-close",
    idleOff: "Off (manual)",
    idle5m: "5 min",
    idle15m: "15 min",
    idle30m: "30 min",
    tabCapHint: "Oldest AI tab auto-closes when full",
    tabCapHintUnlimited: "No cap · close anytime in 1 click",
    closeAiTabs: "Close AI tabs",
    closedAiTabs: "✓ Closed AI tabs",
    bgTabs: "Open AI tabs in background (no focus steal)",
    hud: "Show automation HUD with Esc to stop",
    paymentGuard: "Block banking and checkout actions",
    denylist: "Domain rules (one per line)",
    domainModeDeny: "Denylist · Block",
    domainModeAllow: "Allowlist · Only allow",
    domainPlaceholderDeny: "bank.example.com\nvault.bitwarden.com",
    domainPlaceholderAllow: "github.com\nlocalhost",
    savePolicy: "Save Safety Policy",
    saved: "✓ Saved",
    secAudit: "Local audit log",
    auditRetention: "Auto-clean",
    ret1h: "Keep 1h",
    ret8h: "Keep 8h",
    ret1d: "Keep 1d",
    ret7d: "Keep 7d",
    ret30d: "Keep 30d",
    retManual: "Manual only",
    auditRetentionSaved: "Password fields redacted · Retention updated",
    exportLogs: "Export",
    clearLogs: "Clear",
    emptyLogs: "No tool calls yet. Every AI action is logged locally here.",
    footer: "Hard boundaries: Zero Shell · Zero File Write · Zero Eval · Zero Tunnels · Zero Auto-Update",
  },
};

const els = {
  detailsLabel: document.getElementById("lbl-details"),
  modeDescription: document.getElementById("mode-description"),
  auditNote: document.getElementById("audit-note"),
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
  lblMaxTabs: document.getElementById("lbl-max-tabs"),
  lblIdleClose: document.getElementById("lbl-idle-close"),
  lblTabCapHint: document.getElementById("lbl-tab-cap-hint"),
  selectMaxTabs: document.getElementById("select-max-tabs"),
  selectIdleClose: document.getElementById("select-idle-close"),
  btnCloseAiTabs: document.getElementById("btn-close-ai-tabs"),
  lblBgTabs: document.getElementById("lbl-bg-tabs"),
  chkBgTabs: document.getElementById("chk-bg-tabs"),
  lblHud: document.getElementById("lbl-hud"),
  lblPaymentGuard: document.getElementById("lbl-payment-guard"),
  lblDenylist: document.getElementById("lbl-denylist"),
  selectDomainMode: document.getElementById("select-domain-mode"),
  selectMode: document.getElementById("select-mode"),
  chkTabGroup: document.getElementById("chk-tabgroup"),
  chkHud: document.getElementById("chk-hud"),
  chkPaymentGuard: document.getElementById("chk-payment-guard"),
  textareaDenylist: document.getElementById("textarea-denylist"),
  btnSavePolicy: document.getElementById("btn-save-policy"),
  policySaved: document.getElementById("policy-saved"),
  secAudit: document.getElementById("sec-audit"),
  lblAuditRetention: document.getElementById("lbl-audit-retention"),
  selectAuditRetention: document.getElementById("select-audit-retention"),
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

let lastAiTabCount = 0;

function updateTabCapHint() {
  const cap = Number(els.selectMaxTabs.value);
  els.lblTabCapHint.textContent = cap === 0 ? t("tabCapHintUnlimited") : t("tabCapHint");
}

function updateDomainPlaceholder() {
  els.textareaDenylist.placeholder =
    els.selectDomainMode.value === "allowlist" ? t("domainPlaceholderAllow") : t("domainPlaceholderDeny");
}

function updateCloseAiTabsButton(count = lastAiTabCount) {
  lastAiTabCount = Math.max(0, Number(count) || 0);
  els.btnCloseAiTabs.textContent = `${t("closeAiTabs")} (${lastAiTabCount})`;
  els.btnCloseAiTabs.disabled = lastAiTabCount === 0;
}

function flashPolicySaved(msg) {
  els.policySaved.textContent = msg || t("saved");
  setTimeout(() => {
    if (els.policySaved.textContent === (msg || t("saved"))) {
      els.policySaved.textContent = "";
    }
  }, 1800);
}

function updateModeDescription() {
  els.modeDescription.textContent = t(els.selectMode.value);
}

function applyLanguage() {
  document.documentElement.lang = activeLang === "zh" ? "zh-CN" : "en";
  els.detailsLabel.textContent = t("details");
  els.auditNote.textContent = t("auditNote");
  els.btnDismissQs.title = t("dismiss");
  els.btnDismissQs.setAttribute("aria-label", t("dismiss"));
  updateModeDescription();
  els.brandSub.textContent = t("sub");
  els.btnLang.title = t("langBtn");
  els.btnLang.setAttribute("aria-label", t("langBtn"));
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
  els.lblMaxTabs.textContent = t("maxTabs");
  els.selectMaxTabs.options[0].textContent = t("maxTabs1");
  els.selectMaxTabs.options[1].textContent = t("maxTabs2");
  els.selectMaxTabs.options[2].textContent = t("maxTabs3");
  els.selectMaxTabs.options[3].textContent = t("maxTabs5");
  els.selectMaxTabs.options[4].textContent = t("maxTabsUnlimited");
  els.lblIdleClose.textContent = t("idleClose");
  els.selectIdleClose.options[0].textContent = t("idleOff");
  els.selectIdleClose.options[1].textContent = t("idle5m");
  els.selectIdleClose.options[2].textContent = t("idle15m");
  els.selectIdleClose.options[3].textContent = t("idle30m");
  updateTabCapHint();
  updateCloseAiTabsButton(lastAiTabCount);
  els.lblBgTabs.textContent = t("bgTabs");
  els.lblHud.textContent = t("hud");
  els.lblPaymentGuard.textContent = t("paymentGuard");
  els.lblDenylist.textContent = t("denylist");
  els.selectDomainMode.options[0].textContent = t("domainModeDeny");
  els.selectDomainMode.options[1].textContent = t("domainModeAllow");
  updateDomainPlaceholder();
  els.btnSavePolicy.textContent = t("savePolicy");
  els.secAudit.textContent = t("secAudit");
  els.lblAuditRetention.textContent = t("auditRetention");
  els.selectAuditRetention.setAttribute("aria-label", t("auditRetention"));
  els.selectAuditRetention.options[0].textContent = t("ret1h");
  els.selectAuditRetention.options[1].textContent = t("ret8h");
  els.selectAuditRetention.options[2].textContent = t("ret1d");
  els.selectAuditRetention.options[3].textContent = t("ret7d");
  els.selectAuditRetention.options[4].textContent = t("ret30d");
  els.selectAuditRetention.options[5].textContent = t("retManual");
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

let hydratedFromGetState = false;
let tokenHydrated = false;
let tokenDirty = false;
let connectInFlight = false;
let lastStateRevision = 0;

function renderState(payload, { isHydration = false } = {}) {
  if (!payload || typeof payload !== "object") return;
  if (!isHydration && typeof payload.revision === "number" && payload.revision < lastStateRevision) {
    return;
  }
  if (typeof payload.revision === "number" && payload.revision > lastStateRevision) {
    lastStateRevision = payload.revision;
  }

  latestStatePayload = payload;
  const { settings, runtimeState, auditLogs, extensionId } = payload;

  if (extensionId) {
    els.inputExtId.value = extensionId;
  }

  if (settings && settings.dismissedQuickstart !== undefined) {
    dismissedQuickstart = Boolean(settings.dismissedQuickstart);
  }
  if (settings && settings.autoConnect !== undefined) {
    els.chkAutoconnect.checked = settings.autoConnect !== false;
  }

  // Hydrate credentials strictly from GET_STATE so an early STATE_UPDATE never drops the token
  if (isHydration && settings && !tokenHydrated && !tokenDirty && typeof settings.token === "string") {
    tokenHydrated = true;
    els.inputToken.value = settings.token;
  }

  if (!initializedForm && settings && (isHydration || hydratedFromGetState)) {
    initializedForm = true;
    if (settings.uiLang === "zh" || settings.uiLang === "en") {
      activeLang = settings.uiLang;
    }
    applyLanguage();
    els.inputPort.value = String(settings.port || 18765);
    els.chkAutoconnect.checked = settings.autoConnect !== false;
    els.selectMode.value = settings.permissionMode || "full";
    updateModeDescription();
    els.chkTabGroup.checked = settings.autoTabGroup !== false;
    els.selectMaxTabs.value = String(settings.maxAiTabs ?? 3);
    els.selectIdleClose.value = String(settings.idleCloseMinutes ?? 0);
    updateTabCapHint();
    els.chkBgTabs.checked = Boolean(settings.backgroundTabs);
    els.chkHud.checked = settings.showHud !== false;
    els.chkPaymentGuard.checked = settings.protectPaymentPages !== false;
    els.selectDomainMode.value = settings.domainPolicyMode === "allowlist" ? "allowlist" : "denylist";
    updateDomainPlaceholder();
    els.selectAuditRetention.value = String(settings.auditRetentionHours ?? 168);
    els.textareaDenylist.value = Array.isArray(settings.denylist) ? settings.denylist.join("\n") : "";
  }

  const rs = runtimeState || {};
  updateCloseAiTabsButton(rs.aiTabCount ?? 0);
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
    els.btnConnect.disabled = Boolean(rs.killSwitchActive || !hydratedFromGetState || connectInFlight);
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

els.selectMode.addEventListener("change", updateModeDescription);

els.selectMaxTabs.addEventListener("change", async () => {
  updateTabCapHint();
  const res = await sendBg({
    type: "SAVE_SETTINGS",
    payload: { maxAiTabs: Number(els.selectMaxTabs.value) },
  });
  if (res?.ok) flashPolicySaved();
});

els.selectIdleClose.addEventListener("change", async () => {
  const res = await sendBg({
    type: "SAVE_SETTINGS",
    payload: { idleCloseMinutes: Number(els.selectIdleClose.value) },
  });
  if (res?.ok) flashPolicySaved();
});

els.chkBgTabs.addEventListener("change", async () => {
  const res = await sendBg({
    type: "SAVE_SETTINGS",
    payload: { backgroundTabs: els.chkBgTabs.checked },
  });
  if (res?.ok) flashPolicySaved();
});

els.selectDomainMode.addEventListener("change", () => {
  updateDomainPlaceholder();
});

els.btnCloseAiTabs.addEventListener("click", async () => {
  const res = await sendBg({ type: "CLOSE_AI_TABS" });
  if (res?.ok) {
    updateCloseAiTabsButton(0);
    if (res.closedCount > 0) {
      flashPolicySaved(`${t("closedAiTabs")} (${res.closedCount})`);
    }
  }
});

els.selectAuditRetention.addEventListener("change", async () => {
  const hours = Number(els.selectAuditRetention.value);
  const res = await sendBg({
    type: "SAVE_SETTINGS",
    payload: { auditRetentionHours: hours },
  });
  if (res?.ok) {
    els.auditNote.textContent = t("auditRetentionSaved");
    setTimeout(() => {
      els.auditNote.textContent = t("auditNote");
    }, 2000);
  }
});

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

els.inputToken.addEventListener("input", () => {
  tokenDirty = true;
});

els.btnConnect.addEventListener("click", async () => {
  if (connectInFlight) return;
  connectInFlight = true;
  els.btnConnect.disabled = true;
  showError("");
  try {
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
  } finally {
    connectInFlight = false;
    if (latestStatePayload) renderState(latestStatePayload);
  }
});

els.btnDisconnect.addEventListener("click", async () => {
  const res = await sendBg({ type: "DISCONNECT" });
  if (!res?.ok && res?.error) showError(res.error);
});

els.chkAutoconnect.addEventListener("change", async () => {
  await sendBg({
    type: "SAVE_SETTINGS",
    payload: { autoConnect: els.chkAutoconnect.checked },
  });
});

els.btnKill.addEventListener("click", async () => {
  const res = await sendBg({ type: "KILL_SWITCH" });
  if (!res?.ok && res?.error) showError(res.error);
});

els.btnReleaseKill.addEventListener("click", async () => {
  const res = await sendBg({ type: "RELEASE_KILL_SWITCH" });
  if (!res?.ok && res?.error) showError(res.error);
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
      maxAiTabs: Number(els.selectMaxTabs.value),
      idleCloseMinutes: Number(els.selectIdleClose.value),
      backgroundTabs: els.chkBgTabs.checked,
      showHud: els.chkHud.checked,
      protectPaymentPages: els.chkPaymentGuard.checked,
      domainPolicyMode: els.selectDomainMode.value,
      denylist,
      autoConnect: els.chkAutoconnect.checked,
    },
  });
  if (res?.ok) {
    flashPolicySaved();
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

async function hydrateInitialState() {
  try {
    const initial = await sendBg({ type: "GET_STATE" });
    if (initial?.ok) {
      hydratedFromGetState = true;
      renderState(initial, { isHydration: true });
    }
  } catch {}
}

els.btnConnect.disabled = true;
applyLanguage();
connectUiPort();
await hydrateInitialState();
