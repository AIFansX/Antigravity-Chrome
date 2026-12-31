/**
 * Antigravity-Chrome (Antigravity Net.Coffee Extension) — Manifest V3 Service Worker
 *
 * Security & MV3 reliability guarantees:
 * - Zero global-only persistent state (settings/logs in chrome.storage.local,
 *   ephemeral runtime/approval status synced to chrome.storage.session).
 * - Connects ONLY to ws://127.0.0.1:<port>/bridge using first-frame Pairing Token auth.
 * - Hard-blocks privileged schemes (chrome://, chrome-extension://, file://, javascript:, data:).
 * - Enforces Permission Mode (full / confirm / readonly), Domain Denylist (including tab switch/close),
 *   and instant Kill Switch.
 * - Redacts password values in local audit logs — both heuristically AND whenever DOM confirms
 *   target input type === "password" (even when targeted only by ref).
 * - Reconciles live WebSocket state across MV3 worker restarts + chrome.runtime.onStartup auto-reconnect.
 */
import {
  injectedCheckWaitCondition,
  injectedClearHud,
  injectedClick,
  injectedFillForm,
  injectedHover,
  injectedPressKey,
  injectedReadPage,
  injectedScroll,
  injectedSelect,
  injectedShowHud,
  injectedSnapshot,
  injectedType,
} from "./dom-actions.js";

const DEFAULT_SETTINGS = {
  port: 18765,
  token: "",
  autoConnect: true,
  permissionMode: "full", // "full" | "confirm" | "readonly"
  showHud: true,
  autoTabGroup: true,
  maxAiTabs: 3, // 0 = unlimited, 1 | 2 | 3 | 5
  idleCloseMinutes: 0, // 0 = off, 5 | 15 | 30
  backgroundTabs: false, // true = open AI tabs in background without stealing focus
  domainPolicyMode: "denylist", // "denylist" | "allowlist"
  protectPaymentPages: true,
  auditRetentionHours: 168, // 0 = manual, 1, 8, 24, 168 (7d), 720 (30d)
  dismissedQuickstart: false,
  denylist: [],
  uiLang: "auto", // "auto" | "zh" | "en"
};

const ALLOWED_AUDIT_RETENTION_HOURS = new Set([0, 1, 8, 24, 168, 720]);
const ALLOWED_MAX_AI_TABS = new Set([0, 1, 2, 3, 5]);
const ALLOWED_IDLE_CLOSE_MINUTES = new Set([0, 5, 15, 30]);

const READ_ONLY_TOOLS = new Set([
  "browser_status",
  "browser_list_tabs",
  "browser_snapshot",
  "browser_read_page",
  "browser_batch_read",
  "browser_hover",
  "browser_scroll",
  "browser_wait_for",
  "browser_screenshot",
]);

const BUILTIN_PAYMENT_HOSTS = [
  "alipay.com",
  "pay.weixin.qq.com",
  "wx.tenpay.com",
  "checkout.stripe.com",
  "paypal.com",
  "icbc.com.cn",
  "cmbchina.com",
  "ccb.com",
  "abchina.com",
  "boc.cn",
  "bankcomm.com",
];

const BUILTIN_PAYMENT_PATHS = ["/checkout", "/cashier", "/pay/", "/payment", "/billing/pay"];

const RECONNECT_ALARM = "chrome-mcp-pilot-watchdog";
const AUDIT_PRUNE_ALARM = "antigravity-chrome-audit-prune";
const IDLE_TAB_CLEANUP_ALARM = "antigravity-chrome-idle-tabs";
const MAX_AUDIT_ENTRIES = 200;
const HEARTBEAT_INTERVAL_MS = 18_000;
const PONG_WAIT_MS = 10_000;
const HANDSHAKE_TIMEOUT_MS = 10_000;
const STABLE_RESET_MS = 30_000;
const RECONNECT_BACKOFF_MS = [1000, 2000, 5000, 10_000, 15_000];

let connectionEpoch = 0;
let connectionIntent = "enabled"; // "enabled" | "disconnected" | "killed"
let currentAttempt = null; // { generation, phase, socket, authenticated, handshakeTimer, heartbeatTimer, pongTimer, stableTimer, pendingProbeId, expectedNextTickAt, abortController, settled, resolveReady, readyPromise }
let reconnectTimer = null;
let reconnectAttempt = 0;
let probeSeq = 0;
let stateRevision = 0;
let stateWriteChain = Promise.resolve();
let alarmEnsurePromise = null;
const pendingApprovals = new Map();

function enqueueStateWrite(fn) {
  const next = stateWriteChain.then(fn, fn);
  stateWriteChain = next.catch(() => {});
  return next;
}

function getConfigFingerprint(port, token) {
  const t = String(token || "").trim();
  return `${Number(port) || 18765}:${t.length}:${t.slice(0, 6)}:${t.slice(-6)}`;
}

async function getOrCreateInstanceId() {
  const { instanceId } = await chrome.storage.local.get({ instanceId: "" });
  if (typeof instanceId === "string" && instanceId.length >= 16) {
    return instanceId;
  }
  const fresh = crypto.randomUUID();
  await chrome.storage.local.set({ instanceId: fresh });
  return fresh;
}

async function getPersistedKillSwitch() {
  const { killSwitchActive = false } = await chrome.storage.local.get({ killSwitchActive: false });
  return Boolean(killSwitchActive);
}

async function setPersistedKillSwitch(active) {
  await chrome.storage.local.set({ killSwitchActive: Boolean(active) });
}

function throwIfAborted(signal, fallback = "Connection closed while executing browser command.") {
  if (signal?.aborted) {
    throw new Error(typeof signal.reason === "string" && signal.reason ? signal.reason : fallback);
  }
}

function sleepWithSignal(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error(typeof signal.reason === "string" && signal.reason ? signal.reason : "Aborted."));
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      reject(new Error(typeof signal?.reason === "string" && signal.reason ? signal.reason : "Aborted."));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

// Synchronous top-level MV3 setup
chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});

function sanitizeSettingsPatch(raw = {}) {
  const clean = {};
  if (raw.port !== undefined) {
    const p = Number(raw.port);
    if (Number.isInteger(p) && p >= 1024 && p <= 65535) clean.port = p;
  }
  if (typeof raw.token === "string") {
    clean.token = raw.token.trim().slice(0, 256);
  }
  if (raw.autoConnect !== undefined) {
    clean.autoConnect = Boolean(raw.autoConnect);
  }
  if (["full", "confirm", "readonly"].includes(raw.permissionMode)) {
    clean.permissionMode = raw.permissionMode;
  }
  if (raw.showHud !== undefined) {
    clean.showHud = Boolean(raw.showHud);
  }
  if (raw.autoTabGroup !== undefined) {
    clean.autoTabGroup = Boolean(raw.autoTabGroup);
  }
  if (raw.maxAiTabs !== undefined) {
    const cap = Number(raw.maxAiTabs);
    if (ALLOWED_MAX_AI_TABS.has(cap)) {
      clean.maxAiTabs = cap;
    }
  }
  if (raw.idleCloseMinutes !== undefined) {
    const mins = Number(raw.idleCloseMinutes);
    if (ALLOWED_IDLE_CLOSE_MINUTES.has(mins)) {
      clean.idleCloseMinutes = mins;
    }
  }
  if (raw.backgroundTabs !== undefined) {
    clean.backgroundTabs = Boolean(raw.backgroundTabs);
  }
  if (["denylist", "allowlist"].includes(raw.domainPolicyMode)) {
    clean.domainPolicyMode = raw.domainPolicyMode;
  }
  if (raw.protectPaymentPages !== undefined) {
    clean.protectPaymentPages = Boolean(raw.protectPaymentPages);
  }
  if (raw.auditRetentionHours !== undefined) {
    const hrs = Number(raw.auditRetentionHours);
    if (ALLOWED_AUDIT_RETENTION_HOURS.has(hrs)) {
      clean.auditRetentionHours = hrs;
    }
  }
  if (raw.dismissedQuickstart !== undefined) {
    clean.dismissedQuickstart = Boolean(raw.dismissedQuickstart);
  }
  if (Array.isArray(raw.denylist)) {
    clean.denylist = Array.from(
      new Set(
        raw.denylist
          .map((item) => String(item || "").trim().toLowerCase().slice(0, 128))
          .filter(Boolean)
      )
    ).slice(0, 200);
  }
  if (["auto", "zh", "en"].includes(raw.uiLang)) {
    clean.uiLang = raw.uiLang;
  }
  return clean;
}

async function getSettings() {
  const { settings } = await chrome.storage.local.get({ settings: DEFAULT_SETTINGS });
  return { ...DEFAULT_SETTINGS, ...(settings || {}) };
}

async function saveSettings(partial) {
  return await enqueueStateWrite(async () => {
    const current = await getSettings();
    const next = { ...current, ...sanitizeSettingsPatch(partial) };
    await chrome.storage.local.set({ settings: next });
    await broadcastState();
    return next;
  });
}

function getLiveConnectionPhase() {
  if (!currentAttempt) return "DISCONNECTED";
  if (currentAttempt.phase === "READY" && currentAttempt.socket?.readyState === WebSocket.OPEN) {
    return "READY";
  }
  if (currentAttempt.phase === "CONNECTING" || currentAttempt.phase === "AUTHENTICATING") {
    return currentAttempt.phase;
  }
  return "DISCONNECTED";
}

function isBridgeReady() {
  return getLiveConnectionPhase() === "READY";
}

// Read-only state getter: derives live socket state synchronously from currentAttempt
// and reads durable Kill Switch state from chrome.storage.local.
async function getRuntimeState() {
  const [{ runtimeState }, persistedKill] = await Promise.all([
    chrome.storage.session.get({
      runtimeState: {
        connected: false,
        connecting: false,
        killSwitchActive: false,
        manuallyDisconnected: false,
        authFailedConfigKey: "",
        ownershipConflict: false,
        lastError: "",
        connectedAt: null,
        pendingApproval: null,
      },
    }),
    getPersistedKillSwitch(),
  ]);
  const phase = getLiveConnectionPhase();
  const liveConnected = phase === "READY";
  const liveConnecting = phase === "CONNECTING" || phase === "AUTHENTICATING";
  const killSwitchActive = persistedKill || connectionIntent === "killed";
  const manuallyDisconnected =
    Boolean(runtimeState.manuallyDisconnected) || connectionIntent === "disconnected";
  return {
    ...runtimeState,
    phase,
    connected: liveConnected && !killSwitchActive,
    connecting: liveConnecting && !killSwitchActive,
    killSwitchActive,
    manuallyDisconnected,
    connectedAt: liveConnected && !killSwitchActive ? runtimeState.connectedAt : null,
  };
}

async function updateRuntimeState(partial, { broadcast = true } = {}) {
  return await enqueueStateWrite(async () => {
    const { runtimeState: raw } = await chrome.storage.session.get({
      runtimeState: {
        connected: false,
        connecting: false,
        killSwitchActive: false,
        manuallyDisconnected: false,
        authFailedConfigKey: "",
        ownershipConflict: false,
        lastError: "",
        connectedAt: null,
        pendingApproval: null,
      },
    });
    if (partial.killSwitchActive !== undefined) {
      await setPersistedKillSwitch(Boolean(partial.killSwitchActive));
    }
    const persistedKill =
      partial.killSwitchActive !== undefined ? Boolean(partial.killSwitchActive) : await getPersistedKillSwitch();
    const phase = getLiveConnectionPhase();
    const next = {
      ...raw,
      ...partial,
      phase,
      killSwitchActive: persistedKill,
      connected: phase === "READY" && !persistedKill,
      connecting: (phase === "CONNECTING" || phase === "AUTHENTICATING") && !persistedKill,
    };
    if (!next.connected) {
      next.connectedAt = null;
    }
    await chrome.storage.session.set({ runtimeState: next });
    await updateActionBadge(next);
    if (broadcast) {
      await broadcastState();
    }
    return next;
  });
}

const DEFAULT_ACTION_ICONS = {
  16: "icons/icon-16.png",
  48: "icons/icon-48.png",
  128: "icons/icon-128.png",
};

const ONLINE_ACTION_ICONS = {
  16: "icons/icon-16-on.png",
  48: "icons/icon-48-on.png",
  128: "icons/icon-128-on.png",
};

async function updateActionBadge(state) {
  try {
    if (state.killSwitchActive) {
      await chrome.action.setIcon({ path: DEFAULT_ACTION_ICONS });
      await chrome.action.setBadgeText({ text: "×" });
      await chrome.action.setBadgeBackgroundColor({ color: "#e11d48" });
      await chrome.action.setBadgeTextColor?.({ color: "#ffffff" });
      await chrome.action.setTitle({ title: "Antigravity-Chrome · 已急停（点击打开侧边栏解除）" });
    } else if (state.connected) {
      await chrome.action.setIcon({ path: ONLINE_ACTION_ICONS });
      await chrome.action.setBadgeText({ text: "" });
      await chrome.action.setTitle({ title: "Antigravity-Chrome · 已连接（本机 MCP 在线）" });
    } else if (state.connecting) {
      await chrome.action.setIcon({ path: DEFAULT_ACTION_ICONS });
      await chrome.action.setBadgeText({ text: "·" });
      await chrome.action.setBadgeBackgroundColor({ color: "#4f46d9" });
      await chrome.action.setBadgeTextColor?.({ color: "#ffffff" });
      await chrome.action.setTitle({ title: "Antigravity-Chrome · 正在连接本机 MCP..." });
    } else {
      await chrome.action.setIcon({ path: DEFAULT_ACTION_ICONS });
      await chrome.action.setBadgeText({ text: "" });
      await chrome.action.setTitle({ title: "Antigravity-Chrome · 反重力 Net.Coffee 优化版" });
    }
  } catch {}
}

function pruneAuditLogs(logs = [], retentionHours = 168, nowMs = Date.now()) {
  if (!Array.isArray(logs)) return [];
  if (!retentionHours || retentionHours <= 0) return logs;
  const cutoff = nowMs - retentionHours * 3_600_000;
  return logs.filter((entry) => {
    const ts = Date.parse(entry?.time || "");
    return Number.isFinite(ts) && ts >= cutoff;
  });
}

async function pruneStoredAuditLogs(retentionHoursOverride = null) {
  const settings = retentionHoursOverride === null ? await getSettings() : null;
  const retentionHours =
    retentionHoursOverride !== null ? retentionHoursOverride : settings.auditRetentionHours;
  const { auditLogs = [] } = await chrome.storage.local.get({ auditLogs: [] });
  const pruned = pruneAuditLogs(auditLogs, retentionHours);
  if (pruned.length !== auditLogs.length) {
    await chrome.storage.local.set({ auditLogs: pruned });
  }
  return pruned;
}

async function appendAuditLog(entry) {
  const [settings, { auditLogs = [] }] = await Promise.all([
    getSettings(),
    chrome.storage.local.get({ auditLogs: [] }),
  ]);
  const next = pruneAuditLogs(
    [
      {
        id: crypto.randomUUID(),
        time: new Date().toISOString(),
        ...entry,
      },
      ...auditLogs,
    ],
    settings.auditRetentionHours
  ).slice(0, MAX_AUDIT_ENTRIES);
  await chrome.storage.local.set({ auditLogs: next });
  await broadcastState();
}

function publicSettingsView(settings) {
  const { token, ...rest } = settings;
  return {
    ...rest,
    hasToken: Boolean(token && token.length >= 16),
  };
}

async function syncIdleCleanupAlarm(idleCloseMinutes) {
  try {
    if (idleCloseMinutes && idleCloseMinutes > 0) {
      await chrome.alarms.create(IDLE_TAB_CLEANUP_ALARM, { periodInMinutes: 1 });
    } else {
      await chrome.alarms.clear(IDLE_TAB_CLEANUP_ALARM);
    }
  } catch {}
}

async function getManagedAiTabIds() {
  const { managedAiTabs = [] } = await chrome.storage.session.get({ managedAiTabs: [] });
  return Array.isArray(managedAiTabs) ? managedAiTabs.filter((id) => Number.isInteger(id) && id > 0) : [];
}

async function saveManagedAiTabIds(ids) {
  const unique = Array.from(new Set(ids.filter((id) => Number.isInteger(id) && id > 0)));
  await chrome.storage.session.set({ managedAiTabs: unique });
  return unique;
}

async function touchToolActivity() {
  await chrome.storage.session.set({ lastToolActivityAt: Date.now() }).catch(() => {});
}

async function reconcileManagedTabs() {
  const [savedIds, allTabs] = await Promise.all([
    getManagedAiTabIds(),
    chrome.tabs.query({}).catch(() => []),
  ]);
  const liveById = new Map(allTabs.map((t) => [t.id, t]));
  const liveManagedIds = savedIds.filter((id) => {
    const tab = liveById.get(id);
    return Boolean(tab && !tab.pinned);
  });
  if (liveManagedIds.length !== savedIds.length) {
    await saveManagedAiTabIds(liveManagedIds);
  }
  return { managedIds: liveManagedIds, allTabs, liveById };
}

async function getAntigravityGroupTabIds(allTabs = null) {
  if (!chrome.tabGroups?.query) return [];
  try {
    const groups = await chrome.tabGroups.query({ title: ANTIGRAVITY_GROUP_TITLE });
    if (!groups.length) return [];
    const groupIds = new Set(groups.map((g) => g.id));
    const tabs = allTabs || (await chrome.tabs.query({}));
    return tabs.filter((t) => t.id && !t.pinned && groupIds.has(t.groupId)).map((t) => t.id);
  } catch {
    return [];
  }
}

async function getAiTabStats() {
  const { managedIds, allTabs } = await reconcileManagedTabs();
  const groupIds = await getAntigravityGroupTabIds(allTabs);
  const closeable = new Set([...managedIds, ...groupIds]);
  return {
    managedCount: managedIds.length,
    groupCount: groupIds.length,
    closeableCount: closeable.size,
  };
}

async function safeRemoveTabs(tabIds) {
  const uniqueIds = Array.from(new Set(tabIds.filter((id) => Number.isInteger(id) && id > 0)));
  if (uniqueIds.length === 0) return [];
  const allTabs = await chrome.tabs.query({}).catch(() => []);
  const liveById = new Map(allTabs.map((t) => [t.id, t]));
  const toClose = uniqueIds.filter((id) => liveById.has(id));
  if (toClose.length === 0) return [];

  // Prevent accidentally closing an entire Chrome window if all its tabs are in toClose
  const byWindowTotal = new Map();
  const byWindowClose = new Map();
  for (const t of allTabs) {
    byWindowTotal.set(t.windowId, (byWindowTotal.get(t.windowId) || 0) + 1);
  }
  for (const id of toClose) {
    const wId = liveById.get(id).windowId;
    byWindowClose.set(wId, (byWindowClose.get(wId) || 0) + 1);
  }
  for (const [wId, closeCount] of byWindowClose.entries()) {
    if (closeCount >= (byWindowTotal.get(wId) || 0)) {
      await chrome.tabs.create({ windowId: wId, active: false }).catch(() => {});
    }
  }

  await chrome.tabs.remove(toClose).catch(async () => {
    for (const id of toClose) {
      await chrome.tabs.remove(id).catch(() => {});
    }
  });

  const closedSet = new Set(toClose);
  const prevManaged = await getManagedAiTabIds();
  await saveManagedAiTabIds(prevManaged.filter((id) => !closedSet.has(id)));
  return toClose;
}

async function enforceAiTabCapBeforeOpen(settings) {
  const cap = Number(settings?.maxAiTabs) || 0;
  if (cap <= 0) return [];
  const { managedIds, liveById } = await reconcileManagedTabs();
  if (managedIds.length < cap) return [];

  const needToClose = managedIds.length - cap + 1;
  // Prefer evicting oldest inactive AI-opened tabs first, then oldest active AI-opened tabs
  const ordered = [
    ...managedIds.filter((id) => !liveById.get(id)?.active),
    ...managedIds.filter((id) => liveById.get(id)?.active),
  ];
  const victims = ordered.slice(0, needToClose);
  return await safeRemoveTabs(victims);
}

async function closeAllAiTabs({ includeGroupTabs = true, reason = "manual" } = {}) {
  const { managedIds, allTabs } = await reconcileManagedTabs();
  const groupIds = includeGroupTabs ? await getAntigravityGroupTabIds(allTabs) : [];
  const targets = Array.from(new Set([...managedIds, ...groupIds]));
  if (targets.length === 0) {
    await broadcastState();
    return { ok: true, closedCount: 0, closedTabIds: [] };
  }
  const closedTabIds = await safeRemoveTabs(targets);
  await appendAuditLog({
    tool: reason === "idle" ? "IDLE_AUTO_CLOSE_TABS" : "CLOSE_AI_TABS",
    ok: true,
    args: { closedCount: closedTabIds.length, reason },
  });
  return { ok: true, closedCount: closedTabIds.length, closedTabIds };
}

async function broadcastState() {
  try {
    const [settings, runtimeState, { auditLogs = [] }, aiTabStats] = await Promise.all([
      getSettings(),
      getRuntimeState(),
      chrome.storage.local.get({ auditLogs: [] }),
      getAiTabStats(),
    ]);
    stateRevision += 1;
    await chrome.runtime.sendMessage({
      type: "STATE_UPDATE",
      revision: stateRevision,
      settings: publicSettingsView(settings),
      runtimeState: { ...runtimeState, aiTabCount: aiTabStats.closeableCount, managedAiTabCount: aiTabStats.managedCount },
      auditLogs: auditLogs.slice(0, 60),
      extensionId: chrome.runtime.id,
    });
  } catch {
    // Side panel may not be open — safe to ignore
  }
}

function isAllowedHttpUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== "string") return false;
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

function matchesDomainRule(rawUrl, rules = []) {
  if (!Array.isArray(rules) || rules.length === 0) return "";
  let host = "";
  try {
    host = new URL(rawUrl).hostname.toLowerCase();
  } catch {
    return "";
  }
  for (const rawPattern of rules) {
    const pattern = String(rawPattern || "").trim().toLowerCase();
    if (!pattern) continue;
    const clean = pattern.replace(/^\*\./, "");
    if (host === clean || host.endsWith(`.${clean}`)) {
      return pattern;
    }
  }
  return "";
}

function getDomainPolicyBlockReason(rawUrl, settings) {
  const mode = settings?.domainPolicyMode === "allowlist" ? "allowlist" : "denylist";
  const rules = Array.isArray(settings?.denylist) ? settings.denylist : [];
  if (mode === "allowlist") {
    if (rules.length === 0) {
      return "Allowlist mode is active with no allowed domains configured in Antigravity-Chrome Side Panel.";
    }
    if (!matchesDomainRule(rawUrl, rules)) {
      return `Blocked by user domain allowlist (${rawUrl}).`;
    }
    return "";
  }
  const denied = matchesDomainRule(rawUrl, rules);
  if (denied) {
    return `Blocked by user domain denylist rule "${denied}" (${rawUrl}).`;
  }
  return "";
}

function matchesPaymentGuard(rawUrl, settings) {
  if (settings?.protectPaymentPages === false) return "";
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return "";
  }
  const host = parsed.hostname.toLowerCase();
  const pathname = parsed.pathname.toLowerCase();
  for (const domain of BUILTIN_PAYMENT_HOSTS) {
    if (host === domain || host.endsWith(`.${domain}`)) {
      return `payment host "${domain}"`;
    }
  }
  for (const prefix of BUILTIN_PAYMENT_PATHS) {
    if (pathname === prefix || pathname.startsWith(prefix)) {
      return `checkout route "${prefix}"`;
    }
  }
  return "";
}

function assertUrlPermitted(rawUrl, settings) {
  if (!isAllowedHttpUrl(rawUrl)) {
    throw new Error(
      `Blocked privileged or non-HTTP(S) URL (${rawUrl || "unknown"}). Antigravity-Chrome only accesses http:// and https:// pages.`
    );
  }
  const domainErr = getDomainPolicyBlockReason(rawUrl, settings);
  if (domainErr) {
    throw new Error(domainErr);
  }
  const paymentHit = matchesPaymentGuard(rawUrl, settings);
  if (paymentHit) {
    throw new Error(
      `Blocked by built-in Payment & Checkout Guard (${paymentHit}). Disable this guard in Antigravity-Chrome Side Panel only if you intentionally want AI on payment pages.`
    );
  }
}

function redactArgsForAudit(tool, args, executionResult = null) {
  if (!args || typeof args !== "object") return {};
  const clone = { ...args };
  if (tool === "browser_type") {
    const sel = String(clone.selector || "").toLowerCase();
    const isSensitiveByName =
      sel.includes("pass") || sel.includes("pwd") || sel.includes("secret") || sel.includes("token");
    if (executionResult?.isPassword || isSensitiveByName) {
      clone.text = "•••••• (password)";
    } else if (typeof clone.text === "string" && clone.text.length > 48) {
      clone.text = `${clone.text.slice(0, 48)}… (${clone.text.length} chars)`;
    }
  }
  if (tool === "browser_fill_form" && Array.isArray(clone.fields)) {
    clone.fields = clone.fields.map((f) => ({
      ref: f.ref,
      selector: f.selector,
      value: typeof f.value === "boolean" ? f.value : "•••••• (form field)",
    }));
  }
  if (tool === "browser_run_workflow" && Array.isArray(clone.steps)) {
    clone.steps = clone.steps.map((s) => ({
      action: s.action,
      params: redactArgsForAudit(`browser_${s.action}`, s.params || {}),
    }));
  }
  return clone;
}

async function resolveTargetTab(tabId) {
  if (Number.isInteger(tabId) && tabId > 0) {
    const tab = await chrome.tabs.get(tabId);
    if (!tab) throw new Error(`Tab ${tabId} not found.`);
    return tab;
  }
  const win = await chrome.windows.getLastFocused({ populate: true });
  const activeTab = win?.tabs?.find((t) => t.active);
  if (activeTab) return activeTab;

  const [fallback] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!fallback) throw new Error("No active Chrome tab found.");
  return fallback;
}

function assertTabAccessible(tab, settings) {
  assertUrlPermitted(tab?.url || "", settings);
}

async function waitForTabComplete(tabId, timeoutMs = 20_000) {
  const current = await chrome.tabs.get(tabId).catch(() => null);
  if (current?.status === "complete") return current;

  return await new Promise((resolve) => {
    let settled = false;
    const finish = async () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      chrome.tabs.onUpdated.removeListener(onUpdated);
      const latest = await chrome.tabs.get(tabId).catch(() => current);
      resolve(latest);
    };
    const onUpdated = (updatedId, changeInfo) => {
      if (updatedId === tabId && changeInfo.status === "complete") {
        void finish();
      }
    };
    const timer = setTimeout(() => void finish(), timeoutMs);
    chrome.tabs.onUpdated.addListener(onUpdated);
  });
}

async function cancelAllPendingApprovals(reason = "Connection closed before approval completed.") {
  const entries = Array.from(pendingApprovals.entries());
  for (const [, waiter] of entries) {
    await waiter.cancel(reason);
  }
  await updateRuntimeState({ pendingApproval: null }, { broadcast: false }).catch(() => {});
}

async function requestHumanApproval({ tool, summary, tabUrl, signal }) {
  throwIfAborted(signal, "Connection closed before approval started.");
  const approvalId = crypto.randomUUID();
  const payload = {
    id: approvalId,
    tool,
    summary,
    tabUrl: tabUrl || "",
    requestedAt: new Date().toISOString(),
  };

  await updateRuntimeState({ pendingApproval: payload });

  return await new Promise((resolve, reject) => {
    let settled = false;

    const cleanup = async () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      pendingApprovals.delete(approvalId);
      const cur = await getRuntimeState();
      if (cur.pendingApproval?.id === approvalId) {
        await updateRuntimeState({ pendingApproval: null });
      }
    };

    const onAbort = () => {
      if (settled) return;
      settled = true;
      void cleanup().finally(() => {
        reject(new Error(typeof signal?.reason === "string" && signal.reason ? signal.reason : "Approval cancelled due to disconnect."));
      });
    };

    if (signal?.aborted) {
      onAbort();
      return;
    }
    signal?.addEventListener("abort", onAbort, { once: true });

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      void cleanup().finally(() => {
        reject(new Error("User approval timed out (60s) in Antigravity-Chrome Side Panel."));
      });
    }, 60_000);

    pendingApprovals.set(approvalId, {
      resolve: async (approved) => {
        if (settled) return;
        settled = true;
        await cleanup();
        if (signal?.aborted) {
          reject(new Error("Action aborted because connection closed."));
          return;
        }
        if (approved) resolve(true);
        else reject(new Error("Action denied by user in Antigravity-Chrome Side Panel."));
      },
      cancel: async (reason) => {
        if (settled) return;
        settled = true;
        await cleanup();
        reject(new Error(reason || "Action cancelled."));
      },
    });
  });
}

async function runInTab(tabId, func, args = []) {
  const results = await chrome.scripting.executeScript({
    target: { tabId },
    func,
    args,
  });
  const first = results?.[0];
  if (!first) {
    throw new Error("Script execution returned no result.");
  }
  return first.result;
}

const ANTIGRAVITY_GROUP_TITLE = "Antigravity";

function resolveUiLang(settings) {
  if (settings?.uiLang === "zh" || settings?.uiLang === "en") return settings.uiLang;
  try {
    const uiLocale = chrome.i18n?.getUILanguage?.() || "";
    return uiLocale.toLowerCase().startsWith("zh") ? "zh" : "en";
  } catch {
    return "zh";
  }
}

async function ensureAntigravityTabGroup(tabId, settings) {
  if (!settings?.autoTabGroup || !Number.isInteger(tabId) || tabId <= 0) return null;
  if (!chrome.tabs?.group) return null;
  try {
    const tab = await chrome.tabs.get(tabId);
    if (!tab || tab.pinned) return null; // Chrome cannot group pinned tabs

    let targetGroupId = null;
    if (chrome.tabGroups?.query) {
      const groups = await chrome.tabGroups.query({
        windowId: tab.windowId,
        title: ANTIGRAVITY_GROUP_TITLE,
      });
      if (groups.length > 0) {
        targetGroupId = groups[0].id;
      }
    }

    if (targetGroupId != null) {
      if (tab.groupId !== targetGroupId) {
        await chrome.tabs.group({ groupId: targetGroupId, tabIds: [tabId] });
      }
      if (chrome.tabGroups?.update) {
        await chrome.tabGroups.update(targetGroupId, {
          title: ANTIGRAVITY_GROUP_TITLE,
          color: "purple",
          collapsed: false,
        });
      }
      return targetGroupId;
    }

    const newGroupId = await chrome.tabs.group({
      tabIds: [tabId],
      createProperties: { windowId: tab.windowId },
    });
    if (chrome.tabGroups?.update) {
      await chrome.tabGroups.update(newGroupId, {
        title: ANTIGRAVITY_GROUP_TITLE,
        color: "purple",
        collapsed: false,
      });
    }
    return newGroupId;
  } catch {
    return null;
  }
}

async function maybeShowHud(tabId, settings, zhText, enText) {
  if (!settings.showHud) return;
  const lang = resolveUiLang(settings);
  const action = lang === "en" ? enText || zhText : zhText || enText;
  try {
    await runInTab(tabId, injectedShowHud, [{ action, lang }]);
  } catch {}
}

async function clearHudOnActiveTabs() {
  try {
    const tabs = await chrome.tabs.query({ active: true });
    await Promise.all(
      tabs
        .filter((t) => t.id && isAllowedHttpUrl(t.url))
        .map((t) => runInTab(t.id, injectedClearHud, []).catch(() => {}))
    );
  } catch {}
}

async function executeTool(tool, args = {}, { skipApproval = false, signal = null } = {}) {
  throwIfAborted(signal, "Aborted: extension bridge disconnected.");
  const [settings, state] = await Promise.all([getSettings(), getRuntimeState()]);
  throwIfAborted(signal, "Aborted: extension bridge disconnected.");

  if (state.killSwitchActive && tool !== "browser_status") {
    throw new Error("Kill Switch is active. Disable Kill Switch in Antigravity-Chrome Side Panel to resume.");
  }

  const isReadOnly =
    tool === "browser_run_workflow"
      ? Array.isArray(args.steps) && args.steps.every((s) => READ_ONLY_TOOLS.has(`browser_${s.action}`))
      : READ_ONLY_TOOLS.has(tool);
  if (settings.permissionMode === "readonly" && !isReadOnly) {
    throw new Error(`Tool "${tool}" is blocked because Antigravity-Chrome is in Read-Only mode.`);
  }

  if (tool === "browser_status") {
    const [tab, aiTabStats] = await Promise.all([
      resolveTargetTab(null).catch(() => null),
      getAiTabStats(),
    ]);
    return {
      ok: true,
      extensionName: chrome.runtime.getManifest().name,
      extensionVersion: chrome.runtime.getManifest().version,
      permissionMode: settings.permissionMode,
      domainPolicyMode: settings.domainPolicyMode === "allowlist" ? "allowlist" : "denylist",
      protectPaymentPages: settings.protectPaymentPages !== false,
      autoTabGroup: settings.autoTabGroup !== false,
      backgroundTabs: Boolean(settings.backgroundTabs),
      maxAiTabs: Number(settings.maxAiTabs ?? 3),
      idleCloseMinutes: Number(settings.idleCloseMinutes ?? 0),
      managedAiTabCount: aiTabStats.managedCount,
      aiTabCount: aiTabStats.closeableCount,
      killSwitchActive: state.killSwitchActive,
      denylistCount: settings.denylist.length,
      activeTab: tab ? { tabId: tab.id, title: tab.title, url: tab.url } : null,
    };
  }

  await touchToolActivity();

  if (tool === "browser_list_tabs") {
    const queryOpts = args.currentWindowOnly ? { currentWindow: true } : {};
    const tabs = await chrome.tabs.query(queryOpts);
    return {
      ok: true,
      count: tabs.length,
      tabs: tabs.map((t) => ({
        tabId: t.id,
        windowId: t.windowId,
        index: t.index,
        active: Boolean(t.active),
        pinned: Boolean(t.pinned),
        status: t.status || "",
        title: t.title || "",
        url: t.url || "",
        blocked:
          !isAllowedHttpUrl(t.url) ||
          Boolean(getDomainPolicyBlockReason(t.url, settings)) ||
          Boolean(matchesPaymentGuard(t.url, settings)),
      })),
    };
  }

  // Enforce human approval in "confirm" mode for all state-changing actions
  if (!skipApproval && settings.permissionMode === "confirm" && !isReadOnly) {
    const previewTab = args.tabId
      ? await chrome.tabs.get(args.tabId).catch(() => null)
      : await resolveTargetTab(null).catch(() => null);
    const workflowHint =
      tool === "browser_run_workflow" && Array.isArray(args.steps)
        ? `workflow(${args.steps.map((s) => s.action).join(" -> ")})`
        : `${tool} ${JSON.stringify(redactArgsForAudit(tool, args)).slice(0, 140)}`;
    await requestHumanApproval({
      tool,
      summary: workflowHint,
      tabUrl: args.url || previewTab?.url || "",
      signal,
    });
    throwIfAborted(signal, "Aborted: extension bridge disconnected after approval.");
  }

  if (tool === "browser_run_workflow") {
    const steps = Array.isArray(args.steps) ? args.steps : [];
    const stopOnError = args.stopOnError !== false;
    const compactOutput = args.compactOutput !== false;
    const baseTab = await resolveTargetTab(args.tabId);
    let currentTabId = baseTab.id;

    const summaries = [];
    let lastContentResult = null;
    let lastMeta = { title: baseTab.title || "", url: baseTab.url || "" };

    for (let i = 0; i < steps.length; i += 1) {
      throwIfAborted(signal, `Workflow aborted at step #${i + 1} because the connection closed.`);
      const liveState = await getRuntimeState();
      if (liveState.killSwitchActive) {
        throw new Error(`Workflow aborted at step #${i + 1} because Kill Switch / Esc stop was triggered.`);
      }
      const step = steps[i];
      const subTool = `browser_${step.action}`;
      const subArgs = { ...(step.params || {}), tabId: step.params?.tabId || currentTabId };

      try {
        const res = await executeTool(subTool, subArgs, { skipApproval: true, signal });
        if (res?.tabId) currentTabId = res.tabId;
        if (res?.url) lastMeta.url = res.url;
        if (res?.title) lastMeta.title = res.title;

        const isPayloadStep = step.action === "snapshot" || step.action === "read_page";
        if (isPayloadStep) {
          lastContentResult = res;
        }
        summaries.push({
          step: i + 1,
          action: step.action,
          ok: true,
          ...(compactOutput ? {} : { result: res }),
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        summaries.push({ step: i + 1, action: step.action, ok: false, error: msg });
        if (stopOnError) {
          return {
            ok: false,
            tabId: currentTabId,
            completedSteps: i,
            totalSteps: steps.length,
            failedStep: i + 1,
            error: msg,
            steps: summaries,
            ...lastMeta,
          };
        }
      }
    }

    let closedTabOnDone = false;
    if (args.closeTabOnDone === true && currentTabId) {
      const { managedIds } = await reconcileManagedTabs();
      if (managedIds.includes(currentTabId)) {
        const removed = await safeRemoveTabs([currentTabId]);
        closedTabOnDone = removed.includes(currentTabId);
        await broadcastState();
      }
    }

    return {
      ok: summaries.every((s) => s.ok),
      tabId: currentTabId,
      ...(closedTabOnDone ? { closedTabOnDone: true } : {}),
      completedSteps: summaries.filter((s) => s.ok).length,
      totalSteps: steps.length,
      ...lastMeta,
      steps: summaries,
      ...(lastContentResult ? { finalOutput: lastContentResult.compactText || lastContentResult } : {}),
    };
  }

  if (tool === "browser_batch_read") {
    const urls = Array.isArray(args.urls) ? args.urls : [];
    for (const u of urls) {
      assertUrlPermitted(u, settings);
    }
    const maxChars = Math.min(Math.max(Number(args.maxCharsPerUrl) || 4000, 500), 15000);
    const concurrency = Math.min(Math.max(Math.floor(Number(args.concurrency) || 2), 1), 3);
    const selector = args.selector || "";
    const results = new Array(urls.length);
    let cursor = 0;

    const worker = async () => {
      while (cursor < urls.length) {
        const idx = cursor;
        cursor += 1;
        const targetUrl = urls[idx];
        const liveState = await getRuntimeState();
        if (signal?.aborted || liveState.killSwitchActive) {
          results[idx] = { url: targetUrl, ok: false, error: "Aborted by disconnect or Kill Switch." };
          return;
        }
        let createdTab = null;
        try {
          createdTab = await chrome.tabs.create({ url: targetUrl, active: false });
          throwIfAborted(signal, "Aborted by disconnect.");
          await ensureAntigravityTabGroup(createdTab.id, settings);
          const loaded = await waitForTabComplete(createdTab.id, 18_000);
          throwIfAborted(signal, "Aborted by disconnect.");
          assertTabAccessible(loaded, settings);
          const extracted = await runInTab(createdTab.id, injectedReadPage, [
            { selector, maxChars, offset: 0 },
          ]);
          results[idx] = {
            ok: true,
            url: extracted.url || targetUrl,
            title: extracted.title || "",
            returnedChars: extracted.returnedChars,
            truncated: extracted.truncated,
            text: extracted.text,
          };
        } catch (err) {
          results[idx] = {
            ok: false,
            url: targetUrl,
            error: err instanceof Error ? err.message : String(err),
          };
        } finally {
          if (createdTab?.id) {
            await chrome.tabs.remove(createdTab.id).catch(() => {});
          }
        }
      }
    };

    await Promise.all(Array.from({ length: Math.min(concurrency, urls.length) }, () => worker()));
    return {
      ok: true,
      count: results.length,
      pages: results,
    };
  }

  if (tool === "browser_open_tab") {
    assertUrlPermitted(args.url, settings);

    const evictedTabIds = await enforceAiTabCapBeforeOpen(settings);
    const shouldActivate = settings.backgroundTabs ? false : args.active !== false;
    const created = await chrome.tabs.create({
      url: args.url,
      active: shouldActivate,
    });
    const prevManaged = await getManagedAiTabIds();
    await saveManagedAiTabIds([...prevManaged, created.id]);
    await ensureAntigravityTabGroup(created.id, settings);
    await broadcastState();
    const finalTab = args.waitForLoad === false ? created : await waitForTabComplete(created.id);
    await maybeShowHud(finalTab.id, settings, "已打开新标签页", "Opened tab");
    return {
      ok: true,
      tabId: finalTab.id,
      windowId: finalTab.windowId,
      active: shouldActivate,
      ...(evictedTabIds.length > 0 ? { evictedTabIds } : {}),
      title: finalTab.title || "",
      url: finalTab.url || args.url,
    };
  }

  if (tool === "browser_switch_tab") {
    const existing = await chrome.tabs.get(args.tabId);
    const domainErr = getDomainPolicyBlockReason(existing?.url || "", settings);
    if (domainErr) throw new Error(domainErr);

    const tab = await chrome.tabs.update(args.tabId, { active: true });
    if (tab?.windowId) {
      await chrome.windows.update(tab.windowId, { focused: true }).catch(() => {});
    }
    return { ok: true, tabId: tab.id, title: tab.title || "", url: tab.url || "" };
  }

  if (tool === "browser_close_tab") {
    const existing = await chrome.tabs.get(args.tabId);
    const domainErr = getDomainPolicyBlockReason(existing?.url || "", settings);
    if (domainErr) throw new Error(domainErr);

    await safeRemoveTabs([args.tabId]);
    await broadcastState();
    return { ok: true, closedTabId: args.tabId };
  }

  const tab = await resolveTargetTab(args.tabId);

  if (tool === "browser_navigate") {
    assertUrlPermitted(args.url, settings);

    await ensureAntigravityTabGroup(tab.id, settings);
    await chrome.tabs.update(tab.id, { url: args.url });
    const finalTab = args.waitForLoad === false ? await chrome.tabs.get(tab.id) : await waitForTabComplete(tab.id);
    await maybeShowHud(finalTab.id, settings, "正在导航页面", "Navigated page");
    return { ok: true, tabId: finalTab.id, title: finalTab.title || "", url: finalTab.url || args.url };
  }

  if (tool === "browser_go_back") {
    await ensureAntigravityTabGroup(tab.id, settings);
    await chrome.tabs.goBack(tab.id);
    const finalTab = await waitForTabComplete(tab.id, 10_000);
    await maybeShowHud(finalTab.id, settings, "已返回上一页", "Navigated back");
    return { ok: true, tabId: finalTab.id, title: finalTab.title || "", url: finalTab.url || "" };
  }

  if (tool === "browser_go_forward") {
    await ensureAntigravityTabGroup(tab.id, settings);
    await chrome.tabs.goForward(tab.id);
    const finalTab = await waitForTabComplete(tab.id, 10_000);
    await maybeShowHud(finalTab.id, settings, "已前进下一页", "Navigated forward");
    return { ok: true, tabId: finalTab.id, title: finalTab.title || "", url: finalTab.url || "" };
  }

  if (tool === "browser_reload") {
    assertTabAccessible(tab, settings);
    await ensureAntigravityTabGroup(tab.id, settings);
    await chrome.tabs.reload(tab.id, { bypassCache: Boolean(args.bypassCache) });
    const finalTab = await waitForTabComplete(tab.id, 15_000);
    await maybeShowHud(finalTab.id, settings, "已刷新页面", "Reloaded page");
    return { ok: true, tabId: finalTab.id, title: finalTab.title || "", url: finalTab.url || "" };
  }

  // All page-inspection and DOM-interaction tools enforce strict http(s) + denylist check
  assertTabAccessible(tab, settings);
  await ensureAntigravityTabGroup(tab.id, settings);

  if (tool === "browser_screenshot") {
    if (!tab.active) {
      await chrome.tabs.update(tab.id, { active: true });
      await new Promise((r) => setTimeout(r, 120));
    }
    const format = args.format === "jpeg" ? "jpeg" : "png";
    const dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, {
      format,
      ...(format === "jpeg" ? { quality: Math.min(Math.max(Number(args.quality) || 85, 10), 100) } : {}),
    });
    const base64 = dataUrl.replace(/^data:image\/[a-z]+;base64,/, "");
    await maybeShowHud(tab.id, settings, "已捕获页面截图", "Captured screenshot");
    return {
      ok: true,
      tabId: tab.id,
      title: tab.title || "",
      url: tab.url || "",
      mimeType: format === "jpeg" ? "image/jpeg" : "image/png",
      dataBase64: base64,
    };
  }

  if (tool === "browser_snapshot") {
    await maybeShowHud(tab.id, settings, "正在分析页面交互元素", "Scanning page structure");
    const res = await runInTab(tab.id, injectedSnapshot, [args]);
    return { ok: true, tabId: tab.id, ...res };
  }

  if (tool === "browser_read_page") {
    await maybeShowHud(tab.id, settings, "正在读取页面正文", "Reading page text");
    const res = await runInTab(tab.id, injectedReadPage, [args]);
    return { ok: true, tabId: tab.id, ...res };
  }

  if (tool === "browser_click") {
    const target = args.ref || args.selector;
    await maybeShowHud(tab.id, settings, `点击元素 ${target}`, `Click ${target}`);
    const res = await runInTab(tab.id, injectedClick, [args]);
    return { ...res, tabId: tab.id };
  }

  if (tool === "browser_type") {
    const target = args.ref || args.selector;
    await maybeShowHud(tab.id, settings, `正在输入内容 → ${target}`, `Type → ${target}`);
    const res = await runInTab(tab.id, injectedType, [args]);
    return { ...res, tabId: tab.id };
  }

  if (tool === "browser_fill_form") {
    const count = args.fields?.length || 0;
    await maybeShowHud(tab.id, settings, `正在填写表单（${count} 项）`, `Fill form (${count} fields)`);
    const res = await runInTab(tab.id, injectedFillForm, [args]);
    return { ...res, tabId: tab.id };
  }

  if (tool === "browser_select") {
    const target = args.ref || args.selector;
    await maybeShowHud(tab.id, settings, `选择下拉项 → ${target}`, `Select → ${target}`);
    const res = await runInTab(tab.id, injectedSelect, [args]);
    return { ...res, tabId: tab.id };
  }

  if (tool === "browser_press_key") {
    await maybeShowHud(tab.id, settings, `模拟按键 ${args.key}`, `Key ${args.key}`);
    const res = await runInTab(tab.id, injectedPressKey, [args]);
    return { ...res, tabId: tab.id };
  }

  if (tool === "browser_hover") {
    const target = args.ref || args.selector;
    await maybeShowHud(tab.id, settings, `悬停元素 ${target}`, `Hover ${target}`);
    const res = await runInTab(tab.id, injectedHover, [args]);
    return { ...res, tabId: tab.id };
  }

  if (tool === "browser_scroll") {
    await maybeShowHud(tab.id, settings, "滚动浏览页面", "Scroll page");
    const res = await runInTab(tab.id, injectedScroll, [args]);
    return { ...res, tabId: tab.id };
  }

  if (tool === "browser_wait_for") {
    if (args.delayMs && !args.text && !args.textGone && !args.selector) {
      const ms = Math.min(Math.max(Number(args.delayMs) || 500, 100), 15_000);
      await sleepWithSignal(ms, signal);
      return { ok: true, tabId: tab.id, waitedMs: ms };
    }
    const timeoutMs = Math.min(Math.max(Number(args.timeoutMs) || 10_000, 500), 20_000);
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      throwIfAborted(signal, "Wait aborted because connection closed.");
      const check = await runInTab(tab.id, injectedCheckWaitCondition, [args]);
      if (check?.matched) {
        return { ok: true, tabId: tab.id, ...check };
      }
      await sleepWithSignal(250, signal);
    }
    throw new Error(`Wait condition timed out after ${timeoutMs}ms.`);
  }

  throw new Error(`Unsupported tool: ${tool}`);
}

function clearReconnectTimer() {
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
}

async function ensureReconnectAlarm() {
  if (alarmEnsurePromise) return await alarmEnsurePromise;
  alarmEnsurePromise = (async () => {
    try {
      const existing = await chrome.alarms.get?.(RECONNECT_ALARM);
      if (!existing || existing.periodInMinutes !== 0.5) {
        await chrome.alarms.create(RECONNECT_ALARM, { periodInMinutes: 0.5 });
      }
    } catch {
      await chrome.alarms.create(RECONNECT_ALARM, { periodInMinutes: 0.5 }).catch(() => {});
    }
  })();
  try {
    await alarmEnsurePromise;
  } finally {
    alarmEnsurePromise = null;
  }
}

function clearAttemptTimers(attempt) {
  if (!attempt) return;
  if (attempt.handshakeTimer) {
    clearTimeout(attempt.handshakeTimer);
    attempt.handshakeTimer = null;
  }
  if (attempt.heartbeatTimer) {
    clearInterval(attempt.heartbeatTimer);
    attempt.heartbeatTimer = null;
  }
  if (attempt.pongTimer) {
    clearTimeout(attempt.pongTimer);
    attempt.pongTimer = null;
  }
  if (attempt.stableTimer) {
    clearTimeout(attempt.stableTimer);
    attempt.stableTimer = null;
  }
  attempt.pendingProbeId = null;
}

function settleAttempt(attempt, result) {
  if (!attempt || attempt.settled) return;
  attempt.settled = true;
  attempt.resolveReady?.(result);
}

function disposeAttempt(attempt, reason = "Closed", { closeCode = 1000 } = {}) {
  if (!attempt) return;
  clearAttemptTimers(attempt);
  attempt.phase = "DISCONNECTED";
  attempt.authenticated = false;
  if (!attempt.abortController.signal.aborted) {
    attempt.abortController.abort(reason);
  }
  const ws = attempt.socket;
  attempt.socket = null;
  if (currentAttempt === attempt) {
    currentAttempt = null;
  }
  if (ws) {
    try {
      ws.close(closeCode, reason.slice(0, 100));
    } catch {}
  }
  settleAttempt(attempt, { ok: false, error: reason });
}

function isAttemptCurrent(attempt) {
  return Boolean(attempt && currentAttempt === attempt && attempt.generation === connectionEpoch);
}

function sendPingProbe(attempt) {
  if (!isAttemptCurrent(attempt) || attempt.phase !== "READY" || attempt.socket?.readyState !== WebSocket.OPEN) {
    return false;
  }
  if (attempt.pongTimer) return true; // A probe is already in flight
  const probeId = ++probeSeq;
  attempt.pendingProbeId = probeId;
  try {
    attempt.socket.send(JSON.stringify({ type: "ping", probeId, ts: Date.now() }));
    chrome.runtime.getPlatformInfo?.(() => {});
  } catch {
    if (isAttemptCurrent(attempt)) {
      disposeAttempt(attempt, "Heartbeat send failed");
      void updateRuntimeState({ connected: false, connecting: false, connectedAt: null });
      scheduleQuickReconnect(attempt.generation);
    }
    return false;
  }
  attempt.pongTimer = setTimeout(() => {
    attempt.pongTimer = null;
    if (!isAttemptCurrent(attempt) || attempt.pendingProbeId !== probeId) return;
    disposeAttempt(attempt, "Heartbeat pong timeout");
    void updateRuntimeState({ connected: false, connecting: false, connectedAt: null });
    scheduleQuickReconnect(attempt.generation);
  }, PONG_WAIT_MS);
  return true;
}

function scheduleQuickReconnect(expectedEpoch = connectionEpoch) {
  if (expectedEpoch !== connectionEpoch || connectionIntent !== "enabled") return;
  clearReconnectTimer();
  const baseDelay = RECONNECT_BACKOFF_MS[Math.min(reconnectAttempt, RECONNECT_BACKOFF_MS.length - 1)];
  const jitter = 0.8 + Math.random() * 0.4; // +/-20% jitter
  const delay = Math.round(baseDelay * jitter);
  reconnectAttempt += 1;
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    if (expectedEpoch !== connectionEpoch || connectionIntent !== "enabled") return;
    void ensureBridgeConnectedIfEnabled().catch(() => {});
  }, delay);
}

async function ensureBridgeConnectedIfEnabled({ probe = false } = {}) {
  if (connectionIntent !== "enabled") return false;
  const [settings, state] = await Promise.all([getSettings(), getRuntimeState()]);
  if (connectionIntent !== "enabled") return false;
  if (state.killSwitchActive || state.manuallyDisconnected || !settings.autoConnect || !settings.token) {
    return false;
  }
  const cfgKey = getConfigFingerprint(settings.port, settings.token);
  if (state.authFailedConfigKey && state.authFailedConfigKey === cfgKey) {
    return false;
  }
  if (state.ownershipConflict) {
    return false;
  }
  await ensureReconnectAlarm();
  if (isBridgeReady()) {
    if (probe && currentAttempt) sendPingProbe(currentAttempt);
    return true;
  }
  if (currentAttempt && (currentAttempt.phase === "CONNECTING" || currentAttempt.phase === "AUTHENTICATING")) {
    return false;
  }
  await connectBridge({ silent: true, force: false }).catch(() => {});
  return true;
}

async function connectBridge({ silent = false, force = false } = {}) {
  const startEpoch = connectionEpoch;
  const persistedKill = await getPersistedKillSwitch();
  if (persistedKill || connectionIntent === "killed") {
    throw new Error("Kill Switch is active. Release Kill Switch before connecting.");
  }

  if (!force && currentAttempt) {
    if (currentAttempt.phase === "READY" && currentAttempt.socket?.readyState === WebSocket.OPEN) {
      return { ok: true, alreadyConnected: true };
    }
    if (currentAttempt.phase === "CONNECTING" || currentAttempt.phase === "AUTHENTICATING") {
      return await currentAttempt.readyPromise;
    }
  }

  const [settings, state, instanceId] = await Promise.all([
    getSettings(),
    getRuntimeState(),
    getOrCreateInstanceId(),
  ]);
  if (state.killSwitchActive || connectionIntent === "killed") {
    throw new Error("Kill Switch is active. Release Kill Switch before connecting.");
  }
  if (startEpoch !== connectionEpoch && connectionIntent !== "enabled") {
    return { ok: false, aborted: true };
  }
  if (silent && (connectionIntent !== "enabled" || state.manuallyDisconnected)) {
    return { ok: false, aborted: true };
  }
  if (!settings.token || settings.token.trim().length < 16) {
    throw new Error("Please enter the Pairing Token from your local MCP server first.");
  }
  const port = Number(settings.port) || 18765;
  if (!Number.isInteger(port) || port < 1024 || port > 65535) {
    throw new Error("Port must be an integer between 1024 and 65535.");
  }

  const cfgKey = getConfigFingerprint(port, settings.token);
  if (silent && state.authFailedConfigKey && state.authFailedConfigKey === cfgKey) {
    return { ok: false, error: "Authentication previously failed for this token." };
  }
  if (silent && state.ownershipConflict) {
    return { ok: false, error: "Ownership conflict with another Chrome profile." };
  }

  // Re-check coalescing after async reads so concurrent silent callers never duplicate
  if (!force && currentAttempt) {
    if (currentAttempt.phase === "READY" && currentAttempt.socket?.readyState === WebSocket.OPEN) {
      return { ok: true, alreadyConnected: true };
    }
    if (currentAttempt.phase === "CONNECTING" || currentAttempt.phase === "AUTHENTICATING") {
      return await currentAttempt.readyPromise;
    }
  }

  // Synchronously claim a new connection epoch and dispose any previous attempt BEFORE creating a socket
  clearReconnectTimer();
  const prevAttempt = currentAttempt;
  connectionEpoch += 1;
  const generation = connectionEpoch;
  if (prevAttempt) {
    disposeAttempt(prevAttempt, "Superseded by new connection attempt");
  }

  let resolveReady;
  const readyPromise = new Promise((resolve) => {
    resolveReady = resolve;
  });

  // STRICT SECURITY INVARIANT: Connect ONLY to 127.0.0.1 loopback, never pass token in URL
  const wsUrl = `ws://127.0.0.1:${port}/bridge`;
  const ws = new WebSocket(wsUrl);

  const attempt = {
    generation,
    phase: "CONNECTING",
    socket: ws,
    authenticated: false,
    handshakeTimer: null,
    heartbeatTimer: null,
    pongTimer: null,
    stableTimer: null,
    pendingProbeId: null,
    expectedNextTickAt: 0,
    abortController: new AbortController(),
    settled: false,
    resolveReady,
    readyPromise,
  };
  currentAttempt = attempt;

  void updateRuntimeState({
    ...(silent
      ? {}
      : {
          lastError: "",
          manuallyDisconnected: false,
          authFailedConfigKey: "",
          ownershipConflict: false,
        }),
  });

  // Unified handshake deadline covering BOTH TCP/WS open AND auth_ok
  attempt.handshakeTimer = setTimeout(() => {
    attempt.handshakeTimer = null;
    if (!isAttemptCurrent(attempt) || attempt.phase === "READY") return;
    const errMsg = `Timed out connecting to 127.0.0.1:${port}. Ensure Antigravity / MCP server is running.`;
    disposeAttempt(attempt, silent ? "Handshake timeout" : errMsg);
    void updateRuntimeState({
      connected: false,
      connecting: false,
      ...(silent ? {} : { lastError: errMsg }),
    });
    scheduleQuickReconnect(generation);
  }, HANDSHAKE_TIMEOUT_MS);

  ws.addEventListener("open", () => {
    if (!isAttemptCurrent(attempt)) {
      try {
        ws.close(1000, "Stale attempt");
      } catch {}
      return;
    }
    attempt.phase = "AUTHENTICATING";
    try {
      ws.send(
        JSON.stringify({
          type: "auth",
          token: settings.token.trim(),
          version: chrome.runtime.getManifest().version,
          instanceId,
          takeover: Boolean(force),
        })
      );
    } catch {
      if (isAttemptCurrent(attempt)) {
        disposeAttempt(attempt, "Auth send failed");
        scheduleQuickReconnect(generation);
      }
    }
  });

  ws.addEventListener("message", async (event) => {
    if (!isAttemptCurrent(attempt)) return;

    let msg;
    try {
      msg = JSON.parse(String(event.data || ""));
    } catch {
      return;
    }
    if (!msg || typeof msg !== "object" || Array.isArray(msg)) {
      return;
    }

    if (!attempt.authenticated) {
      if (msg.type === "auth_ok") {
        if (!isAttemptCurrent(attempt) || connectionIntent !== "enabled") {
          disposeAttempt(attempt, "Connection intent changed during auth");
          return;
        }
        if (attempt.handshakeTimer) {
          clearTimeout(attempt.handshakeTimer);
          attempt.handshakeTimer = null;
        }
        attempt.authenticated = true;
        attempt.phase = "READY";
        settleAttempt(attempt, { ok: true });

        await updateRuntimeState({
          connected: true,
          connecting: false,
          authFailedConfigKey: "",
          ownershipConflict: false,
          lastError: "",
          connectedAt: new Date().toISOString(),
        });
        if (!isAttemptCurrent(attempt)) return;

        await ensureReconnectAlarm();
        if (!isAttemptCurrent(attempt)) return;

        // Reset reconnect backoff only after the connection stays healthy for STABLE_RESET_MS
        attempt.stableTimer = setTimeout(() => {
          attempt.stableTimer = null;
          if (isAttemptCurrent(attempt) && attempt.phase === "READY") {
            reconnectAttempt = 0;
          }
        }, STABLE_RESET_MS);

        attempt.expectedNextTickAt = Date.now() + HEARTBEAT_INTERVAL_MS;
        attempt.heartbeatTimer = setInterval(() => {
          if (!isAttemptCurrent(attempt)) {
            clearAttemptTimers(attempt);
            return;
          }
          if (attempt.socket?.readyState !== WebSocket.OPEN) {
            disposeAttempt(attempt, "Socket not open");
            void updateRuntimeState({ connected: false, connecting: false, connectedAt: null });
            scheduleQuickReconnect(generation);
            return;
          }
          const now = Date.now();
          const lagMs = now - attempt.expectedNextTickAt;
          attempt.expectedNextTickAt = now + HEARTBEAT_INTERVAL_MS;

          // OS sleep/wake detection: discard any stale pre-sleep probe and issue a fresh recovery probe
          if (lagMs > HEARTBEAT_INTERVAL_MS && attempt.pongTimer) {
            clearTimeout(attempt.pongTimer);
            attempt.pongTimer = null;
            attempt.pendingProbeId = null;
          }
          sendPingProbe(attempt);
        }, HEARTBEAT_INTERVAL_MS);
        return;
      }

      if (msg.type === "auth_error") {
        const isOwnershipConflict = msg.code === 4009;
        const errMsg = msg.error || "Invalid Pairing Token.";
        clearReconnectTimer();
        disposeAttempt(attempt, errMsg, { closeCode: isOwnershipConflict ? 4009 : 4003 });
        await chrome.alarms.clear(RECONNECT_ALARM).catch(() => {});
        await updateRuntimeState({
          connected: false,
          connecting: false,
          lastError: errMsg,
          ...(isOwnershipConflict ? { ownershipConflict: true } : { authFailedConfigKey: cfgKey }),
        });
        return;
      }

      // Strictly reject/ignore any application messages (e.g. tool requests) before auth_ok
      return;
    }

    if (msg.type === "ping") {
      // Server-driven JSON keepalive — reply with matched probeId and touch MV3 API
      if (isAttemptCurrent(attempt) && attempt.socket?.readyState === WebSocket.OPEN) {
        try {
          attempt.socket.send(
            JSON.stringify({
              type: "pong",
              ...(msg.probeId !== undefined ? { probeId: msg.probeId } : {}),
              ts: msg.ts || Date.now(),
            })
          );
          chrome.runtime.getPlatformInfo?.(() => {});
        } catch {}
      }
      return;
    }

    if (msg.type === "pong") {
      // Only clear pong timer when the echoed probeId matches our outstanding probe
      if (
        attempt.pongTimer &&
        (attempt.pendingProbeId === null || msg.probeId === undefined || msg.probeId === attempt.pendingProbeId)
      ) {
        clearTimeout(attempt.pongTimer);
        attempt.pongTimer = null;
        attempt.pendingProbeId = null;
      }
      return;
    }

    if (msg.type === "request" && msg.id != null) {
      const started = Date.now();
      const signal = attempt.abortController.signal;
      try {
        const result = await executeTool(msg.tool, msg.args, { signal });
        if (isAttemptCurrent(attempt) && attempt.socket?.readyState === WebSocket.OPEN && !signal.aborted) {
          attempt.socket.send(JSON.stringify({ type: "response", id: msg.id, ok: true, result }));
        }
        if (msg.tool !== "browser_status") {
          const safeArgs = redactArgsForAudit(msg.tool, msg.args, result);
          await appendAuditLog({
            tool: msg.tool,
            ok: true,
            durationMs: Date.now() - started,
            args: safeArgs,
            tabId: result?.tabId ?? msg.args?.tabId ?? null,
            url: result?.url || "",
          });
        }
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : String(err);
        if (isAttemptCurrent(attempt) && attempt.socket?.readyState === WebSocket.OPEN && !signal.aborted) {
          attempt.socket.send(JSON.stringify({ type: "response", id: msg.id, ok: false, error: errMsg }));
        }
        const safeArgs = redactArgsForAudit(msg.tool, msg.args);
        await appendAuditLog({
          tool: msg.tool,
          ok: false,
          durationMs: Date.now() - started,
          args: safeArgs,
          error: errMsg,
        });
      }
    }
  });

  ws.addEventListener("close", async (ev) => {
    if (!isAttemptCurrent(attempt)) return;
    const isAuthFailure = ev.code === 4003;
    const isOwnershipConflict = ev.code === 4009;
    const closeReason =
      isAuthFailure
        ? "Pairing Token verification failed"
        : isOwnershipConflict
          ? ev.reason || "Another Chrome profile is connected. Click Connect to take over."
          : silent
            ? ""
            : ev.reason || "";

    disposeAttempt(attempt, closeReason || attempt.lastErrorMsg || "Socket closed");
    await cancelAllPendingApprovals("Connection closed before approval completed.");

    const [latestSettings, cur] = await Promise.all([getSettings(), getRuntimeState()]);
    if (generation !== connectionEpoch) return;

    await updateRuntimeState({
      connected: false,
      connecting: false,
      connectedAt: null,
      ...(isAuthFailure ? { authFailedConfigKey: cfgKey } : {}),
      ...(isOwnershipConflict ? { ownershipConflict: true } : {}),
      lastError: cur.lastError || closeReason,
    });
    if (generation !== connectionEpoch) return;

    if (isAuthFailure || isOwnershipConflict) {
      await chrome.alarms.clear(RECONNECT_ALARM).catch(() => {});
      return;
    }

    if (
      connectionIntent === "enabled" &&
      !cur.killSwitchActive &&
      !cur.manuallyDisconnected &&
      latestSettings.autoConnect &&
      latestSettings.token
    ) {
      await ensureReconnectAlarm();
      scheduleQuickReconnect(generation);
    }
  });

  ws.addEventListener("error", async () => {
    if (!isAttemptCurrent(attempt)) return;
    const errMsg = `Cannot reach local MCP server at 127.0.0.1:${port}. Ensure Antigravity / MCP server is running.`;
    attempt.lastErrorMsg = errMsg;
    if (!silent) {
      await updateRuntimeState({
        connected: false,
        connecting: false,
        lastError: errMsg,
      });
    }
  });

  return force ? await readyPromise : { ok: true, connecting: true };
}

async function triggerKillSwitch() {
  // Synchronously seal intent and increment epoch BEFORE any await
  connectionEpoch += 1;
  connectionIntent = "killed";
  clearReconnectTimer();
  if (currentAttempt) {
    disposeAttempt(currentAttempt, "Kill Switch activated");
  }
  await setPersistedKillSwitch(true);
  await cancelAllPendingApprovals("Aborted by Kill Switch.");
  await clearHudOnActiveTabs();
  await chrome.alarms.clear(RECONNECT_ALARM).catch(() => {});
  await updateRuntimeState({
    connected: false,
    connecting: false,
    killSwitchActive: true,
    manuallyDisconnected: true,
    pendingApproval: null,
    lastError: "Kill Switch active: local bridge disconnected and all AI actions blocked.",
  });
  await appendAuditLog({
    tool: "KILL_SWITCH",
    ok: true,
    args: { action: "disconnected_all" },
  });
}

// Synchronous top-level MV3 listeners
chrome.runtime.onInstalled.addListener(async (details) => {
  await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
  const { settings } = await chrome.storage.local.get("settings");
  if (!settings) {
    await chrome.storage.local.set({ settings: { ...DEFAULT_SETTINGS, autoConnectMigratedV132: true } });
  } else if (details?.reason === "update" && !settings.autoConnectMigratedV132) {
    await chrome.storage.local.set({
      settings: { ...DEFAULT_SETTINGS, ...settings, autoConnect: true, autoConnectMigratedV132: true },
    });
  }
  const [merged, persistedKill] = await Promise.all([getSettings(), getPersistedKillSwitch()]);
  if (persistedKill) {
    connectionIntent = "killed";
  }
  await syncIdleCleanupAlarm(merged.idleCloseMinutes);
  await chrome.alarms.create(AUDIT_PRUNE_ALARM, { periodInMinutes: 30 }).catch(() => {});
  await pruneStoredAuditLogs().catch(() => {});
  await ensureBridgeConnectedIfEnabled().catch(() => {});
});

chrome.runtime.onStartup.addListener(async () => {
  await chrome.alarms.create(AUDIT_PRUNE_ALARM, { periodInMinutes: 30 }).catch(() => {});
  await pruneStoredAuditLogs().catch(() => {});
  const [settings, persistedKill] = await Promise.all([getSettings(), getPersistedKillSwitch()]);
  if (persistedKill) {
    connectionIntent = "killed";
    await updateRuntimeState({ killSwitchActive: true, connected: false, connecting: false });
    return;
  }
  await syncIdleCleanupAlarm(settings.idleCloseMinutes);
  await ensureBridgeConnectedIfEnabled().catch(() => {});
});

chrome.windows?.onFocusChanged?.addListener((windowId) => {
  if (windowId !== chrome.windows.WINDOW_ID_NONE) {
    void ensureBridgeConnectedIfEnabled({ probe: true }).catch(() => {});
  }
});

chrome.tabs.onRemoved.addListener(async (tabId) => {
  const prev = await getManagedAiTabIds();
  if (prev.includes(tabId)) {
    await saveManagedAiTabIds(prev.filter((id) => id !== tabId));
    await broadcastState();
  }
});

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === AUDIT_PRUNE_ALARM) {
    const before = (await chrome.storage.local.get({ auditLogs: [] })).auditLogs.length;
    const after = (await pruneStoredAuditLogs()).length;
    if (after !== before) {
      await broadcastState();
    }
    return;
  }
  if (alarm.name === IDLE_TAB_CLEANUP_ALARM) {
    const [settings, { lastToolActivityAt = 0 }] = await Promise.all([
      getSettings(),
      chrome.storage.session.get({ lastToolActivityAt: 0 }),
    ]);
    if (!settings.idleCloseMinutes || settings.idleCloseMinutes <= 0) {
      await syncIdleCleanupAlarm(0);
      return;
    }
    const { managedIds } = await reconcileManagedTabs();
    if (managedIds.length === 0) return;
    if (lastToolActivityAt > 0 && Date.now() - lastToolActivityAt >= settings.idleCloseMinutes * 60_000) {
      await closeAllAiTabs({ includeGroupTabs: false, reason: "idle" });
    }
    return;
  }
  if (alarm.name !== RECONNECT_ALARM) return;
  await ensureBridgeConnectedIfEnabled({ probe: true }).catch(() => {});
});

chrome.runtime.onConnect.addListener((port) => {
  if (port.name === "sidepanel-keepalive") {
    void ensureBridgeConnectedIfEnabled().catch(() => {});
    port.onDisconnect.addListener(() => {});
  }
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  (async () => {
    try {
      if (message?.type === "GET_STATE") {
        const [settings, runtimeState, aiTabStats] = await Promise.all([
          getSettings(),
          getRuntimeState(),
          getAiTabStats(),
        ]);
        if (
          !runtimeState.connected &&
          !runtimeState.killSwitchActive &&
          !runtimeState.manuallyDisconnected &&
          !runtimeState.ownershipConflict &&
          settings.autoConnect &&
          settings.token
        ) {
          void ensureBridgeConnectedIfEnabled().catch(() => {});
        }
        const auditLogs = await pruneStoredAuditLogs(settings.auditRetentionHours);
        stateRevision += 1;
        sendResponse({
          ok: true,
          revision: stateRevision,
          settings: {
            ...publicSettingsView(settings),
            token: settings.token, // sent once on initial panel hydration
          },
          runtimeState: {
            ...runtimeState,
            aiTabCount: aiTabStats.closeableCount,
            managedAiTabCount: aiTabStats.managedCount,
          },
          auditLogs: auditLogs.slice(0, 60),
          extensionId: chrome.runtime.id,
        });
        return;
      }

      if (message?.type === "SAVE_SETTINGS") {
        const next = await saveSettings(message.payload || {});
        if (message.payload?.idleCloseMinutes !== undefined) {
          await syncIdleCleanupAlarm(next.idleCloseMinutes);
        }
        if (message.payload?.token !== undefined || message.payload?.port !== undefined) {
          await updateRuntimeState({ authFailedConfigKey: "", ownershipConflict: false });
        }
        if (message.payload?.autoConnect === false) {
          clearReconnectTimer();
          await chrome.alarms.clear(RECONNECT_ALARM).catch(() => {});
        } else if (message.payload?.autoConnect === true && next.token) {
          await ensureBridgeConnectedIfEnabled().catch(() => {});
        }
        if (message.payload?.auditRetentionHours !== undefined) {
          await pruneStoredAuditLogs(next.auditRetentionHours);
          await broadcastState();
        }
        sendResponse({ ok: true, settings: publicSettingsView(next) });
        return;
      }

      if (message?.type === "CLOSE_AI_TABS") {
        const res = await closeAllAiTabs({ includeGroupTabs: true, reason: "manual" });
        sendResponse(res);
        return;
      }

      if (message?.type === "CONNECT") {
        const persistedKill = await getPersistedKillSwitch();
        if (persistedKill || connectionIntent === "killed") {
          sendResponse({
            ok: false,
            error: "Kill Switch is active. Click Release Stop before reconnecting.",
          });
          return;
        }
        if (message.payload) {
          await saveSettings(message.payload);
        }
        reconnectAttempt = 0;
        connectionIntent = "enabled";
        await updateRuntimeState({
          manuallyDisconnected: false,
          authFailedConfigKey: "",
          ownershipConflict: false,
        });
        const res = await connectBridge({ silent: false, force: true });
        sendResponse(res);
        return;
      }

      if (message?.type === "DISCONNECT") {
        // Synchronously seal disconnect intent and epoch BEFORE any await
        connectionEpoch += 1;
        connectionIntent = "disconnected";
        clearReconnectTimer();
        if (currentAttempt) {
          disposeAttempt(currentAttempt, "Disconnected by user");
        }
        await cancelAllPendingApprovals("Disconnected by user.");
        await chrome.alarms.clear(RECONNECT_ALARM).catch(() => {});
        await clearHudOnActiveTabs();
        await updateRuntimeState({
          connected: false,
          connecting: false,
          manuallyDisconnected: true,
          pendingApproval: null,
          lastError: "",
        });
        sendResponse({ ok: true });
        return;
      }

      if (message?.type === "KILL_SWITCH" || message?.type === "HUD_ABORT") {
        await triggerKillSwitch();
        sendResponse({ ok: true });
        return;
      }

      if (message?.type === "RELEASE_KILL_SWITCH") {
        connectionEpoch += 1;
        connectionIntent = "disconnected";
        await setPersistedKillSwitch(false);
        await updateRuntimeState({
          killSwitchActive: false,
          manuallyDisconnected: true,
          lastError: "",
        });
        sendResponse({ ok: true });
        return;
      }

      if (message?.type === "RESOLVE_APPROVAL") {
        const waiter = pendingApprovals.get(message.approvalId);
        if (waiter) {
          await waiter.resolve(Boolean(message.approved));
        }
        sendResponse({ ok: true });
        return;
      }

      if (message?.type === "CLEAR_LOGS") {
        await chrome.storage.local.set({ auditLogs: [] });
        await broadcastState();
        sendResponse({ ok: true });
        return;
      }

      sendResponse({ ok: false, error: `Unknown message type: ${message?.type}` });
    } catch (err) {
      sendResponse({ ok: false, error: err instanceof Error ? err.message : String(err) });
    }
  })();
  return true;
});

// Auto-heal local MCP bridge whenever Chrome wakes the MV3 Service Worker (respecting persisted Kill Switch)
void (async () => {
  const persistedKill = await getPersistedKillSwitch();
  if (persistedKill) {
    connectionIntent = "killed";
    const st = await getRuntimeState();
    await updateActionBadge(st);
    return;
  }
  await ensureBridgeConnectedIfEnabled().catch(() => {});
})();
