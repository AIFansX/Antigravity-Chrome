import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { createMcpMessageHandler } from "../server/index.mjs";
import { TOOL_DEFINITIONS, assertSafeHttpUrl, validateToolCall } from "../server/tools-schema.mjs";
import { ExtensionBridge, validateUpgradeHeaders } from "../server/ws-bridge.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

function makeMaskedClientFrame(text) {
  const payload = Buffer.from(text, "utf8");
  const mask = crypto.randomBytes(4);
  const len = payload.length;
  let header;
  if (len < 126) {
    header = Buffer.alloc(6);
    header[0] = 0x81; // FIN + text
    header[1] = 0x80 | len;
    mask.copy(header, 2);
  } else {
    header = Buffer.alloc(8);
    header[0] = 0x81;
    header[1] = 0x80 | 126;
    header.writeUInt16BE(len, 2);
    mask.copy(header, 4);
  }
  const masked = Buffer.alloc(len);
  for (let i = 0; i < len; i += 1) {
    masked[i] = payload[i] ^ mask[i & 3];
  }
  return Buffer.concat([header, masked]);
}

function decodeServerFrames(buf) {
  const frames = [];
  let offset = 0;
  while (offset + 2 <= buf.length) {
    const opcode = buf[offset] & 0x0f;
    let len = buf[offset + 1] & 0x7f;
    let pos = offset + 2;
    if (len === 126) {
      if (pos + 2 > buf.length) break;
      len = buf.readUInt16BE(pos);
      pos += 2;
    } else if (len === 127) {
      if (pos + 8 > buf.length) break;
      len = Number(buf.readBigUInt64BE(pos));
      pos += 8;
    }
    if (pos + len > buf.length) break;
    const payload = buf.subarray(pos, pos + len);
    frames.push({ opcode, text: opcode === 0x1 ? payload.toString("utf8") : "" });
    offset = pos + len;
  }
  return { frames, remaining: buf.subarray(offset) };
}

function openRawUpgrade({ port, host, origin, urlPath = "/bridge" }) {
  return new Promise((resolve, reject) => {
    const key = crypto.randomBytes(16).toString("base64");
    const req = http.request({
      hostname: "127.0.0.1",
      port,
      path: urlPath,
      method: "GET",
      headers: {
        Host: host ?? `127.0.0.1:${port}`,
        ...(origin !== undefined ? { Origin: origin } : {}),
        Connection: "Upgrade",
        Upgrade: "websocket",
        "Sec-WebSocket-Version": "13",
        "Sec-WebSocket-Key": key,
      },
    });
    req.on("upgrade", (res, socket, head) => {
      resolve({ upgraded: true, statusCode: res.statusCode, socket, head });
    });
    req.on("response", (res) => {
      let body = "";
      res.on("data", (c) => {
        body += c.toString("utf8");
      });
      res.on("end", () => resolve({ upgraded: false, statusCode: res.statusCode, body }));
    });
    req.on("error", reject);
    req.end();
  });
}

test("Security: blocks DNS rebinding, web page CSRF origins, wrong extension ID, and query tokens", () => {
  const port = 18765;
  const validExtId = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
  const otherExtId = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";

  // 1. DNS Rebinding host attack
  const dnsRebind = validateUpgradeHeaders(
    {
      url: "/bridge",
      headers: {
        host: "evil.attacker.com:18765",
        origin: `chrome-extension://${validExtId}`,
        upgrade: "websocket",
        "sec-websocket-key": "abc123",
      },
    },
    { port }
  );
  assert.equal(dnsRebind.ok, false);
  assert.equal(dnsRebind.status, 403);

  // 2. Malicious web page Origin (CSWSH / CSRF)
  for (const badOrigin of ["https://evil.com", "http://127.0.0.1:3000", "null", ""]) {
    const res = validateUpgradeHeaders(
      {
        url: "/bridge",
        headers: {
          host: `127.0.0.1:${port}`,
          origin: badOrigin,
          upgrade: "websocket",
          "sec-websocket-key": "abc123",
        },
      },
      { port }
    );
    assert.equal(res.ok, false, `Expected origin "${badOrigin}" to be rejected`);
    assert.equal(res.status, 403);
  }

  // 3. Query string token disallowed
  const queryAttempt = validateUpgradeHeaders(
    {
      url: "/bridge?token=leaked",
      headers: {
        host: `127.0.0.1:${port}`,
        origin: `chrome-extension://${validExtId}`,
        upgrade: "websocket",
        "sec-websocket-key": "abc123",
      },
    },
    { port }
  );
  assert.equal(queryAttempt.ok, false);
  assert.equal(queryAttempt.status, 400);

  // 4. Pinned extension ID check
  const wrongExt = validateUpgradeHeaders(
    {
      url: "/bridge",
      headers: {
        host: `127.0.0.1:${port}`,
        origin: `chrome-extension://${otherExtId}`,
        upgrade: "websocket",
        "sec-websocket-key": "abc123",
      },
    },
    { port, allowedExtensionId: validExtId }
  );
  assert.equal(wrongExt.ok, false);
  assert.equal(wrongExt.status, 403);

  // 5. Valid upgrade passes
  const good = validateUpgradeHeaders(
    {
      url: "/bridge",
      headers: {
        host: `127.0.0.1:${port}`,
        origin: `chrome-extension://${validExtId}`,
        upgrade: "websocket",
        "sec-websocket-key": "abc123",
      },
    },
    { port, allowedExtensionId: validExtId }
  );
  assert.equal(good.ok, true);
  assert.equal(good.extensionId, validExtId);
});

test("Security: blocks javascript:, file://, chrome://, and data: URLs in tool calls", () => {
  const blocked = [
    "javascript:alert(1)",
    "file:///C:/Windows/System32/cmd.exe",
    "chrome://extensions",
    "chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/sidepanel.html",
    "data:text/html,<script>alert(1)</script>",
    "about:blank",
  ];
  for (const url of blocked) {
    assert.throws(() => assertSafeHttpUrl(url), /Blocked disallowed URL protocol/);
    assert.throws(() => validateToolCall("browser_navigate", { url }), /Blocked disallowed URL protocol/);
    assert.throws(() => validateToolCall("browser_open_tab", { url }), /Blocked disallowed URL protocol/);
    assert.throws(
      () => validateToolCall("browser_run_workflow", { steps: [{ action: "navigate", params: { url } }] }),
      /Blocked disallowed URL protocol/
    );
    assert.throws(
      () => validateToolCall("browser_batch_read", { urls: ["https://example.com", url] }),
      /Blocked disallowed URL protocol/
    );
  }

  assert.equal(assertSafeHttpUrl("https://example.com/login"), "https://example.com/login");
  assert.equal(assertSafeHttpUrl("http://127.0.0.1:3000/app"), "http://127.0.0.1:3000/app");

  // Workflow and batch_read bounds enforcement
  assert.throws(() => validateToolCall("browser_run_workflow", { steps: [] }), /1 to 15/);
  assert.throws(
    () => validateToolCall("browser_run_workflow", { steps: [{ action: "eval_js", params: {} }] }),
    /Unsupported workflow action/
  );
  assert.throws(() => validateToolCall("browser_batch_read", { urls: [] }), /1 to 6/);
});

test("End-to-end: WebSocket auth enforcement and MCP JSON-RPC 2.0 tool execution", async () => {
  const token = crypto.randomBytes(32).toString("hex");
  const validExtId = "abcdefghijklmnopabcdefghijklmnop";
  const bridge = new ExtensionBridge({ port: 0, token, allowedExtensionId: validExtId });
  const port = await bridge.start();

  try {
    // Reject web page origin over real TCP socket
    const webAttempt = await openRawUpgrade({ port, origin: "https://attacker.example" });
    assert.equal(webAttempt.upgraded, false);
    assert.equal(webAttempt.statusCode, 403);

    // Reject wrong pairing token on first frame
    const badAuth = await openRawUpgrade({ port, origin: `chrome-extension://${validExtId}` });
    assert.equal(badAuth.upgraded, true);
    const badReply = await new Promise((resolve) => {
      let buf = badAuth.head || Buffer.alloc(0);
      badAuth.socket.on("data", (chunk) => {
        buf = Buffer.concat([buf, chunk]);
        const { frames } = decodeServerFrames(buf);
        const textFrame = frames.find((f) => f.opcode === 0x1);
        if (textFrame) resolve(JSON.parse(textFrame.text));
      });
      badAuth.socket.write(makeMaskedClientFrame(JSON.stringify({ type: "auth", token: "wrong-token-1234567890" })));
    });
    assert.equal(badReply.type, "auth_error");
    badAuth.socket.destroy();

    // Connect as valid authenticated mock Chrome extension
    const goodConn = await openRawUpgrade({ port, origin: `chrome-extension://${validExtId}` });
    assert.equal(goodConn.upgraded, true);

    let recvBuf = goodConn.head || Buffer.alloc(0);
    let authResolve;
    const authDone = new Promise((r) => {
      authResolve = r;
    });

    goodConn.socket.on("data", (chunk) => {
      recvBuf = Buffer.concat([recvBuf, chunk]);
      const parsed = decodeServerFrames(recvBuf);
      recvBuf = parsed.remaining;
      for (const frame of parsed.frames) {
        if (frame.opcode !== 0x1) continue;
        const msg = JSON.parse(frame.text);
        if (msg.type === "auth_ok") {
          authResolve(msg);
        } else if (msg.type === "request") {
          if (msg.tool === "browser_screenshot") {
            goodConn.socket.write(
              makeMaskedClientFrame(
                JSON.stringify({
                  type: "response",
                  id: msg.id,
                  ok: true,
                  result: {
                    tabId: 42,
                    title: "Login Page",
                    url: "https://example.com/login",
                    mimeType: "image/png",
                    dataBase64: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
                  },
                })
              )
            );
          } else if (msg.tool === "browser_snapshot" && msg.args?.compact) {
            goodConn.socket.write(
              makeMaskedClientFrame(
                JSON.stringify({
                  type: "response",
                  id: msg.id,
                  ok: true,
                  result: {
                    title: "Demo",
                    url: "https://example.com",
                    elementCount: 2,
                    compactText: '[UNTRUSTED_PAGE_SNAPSHOT]\n[e1] input(email) "Email"\n[e2] button "Sign In"',
                  },
                })
              )
            );
          } else {
            goodConn.socket.write(
              makeMaskedClientFrame(
                JSON.stringify({
                  type: "response",
                  id: msg.id,
                  ok: true,
                  result: { ok: true, echoedTool: msg.tool, echoedArgs: msg.args },
                })
              )
            );
          }
        }
      }
    });

    goodConn.socket.write(makeMaskedClientFrame(JSON.stringify({ type: "auth", token, version: "1.0.0" })));
    const authOk = await authDone;
    assert.equal(authOk.type, "auth_ok");

    // Test MCP JSON-RPC handler
    const handleRpc = createMcpMessageHandler({ bridge });

    const initRes = await handleRpc({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { protocolVersion: "2025-03-26", clientInfo: { name: "test-client", version: "1.0" } },
    });
    assert.equal(initRes.result.serverInfo.name, "antigravity-chrome");

    const listRes = await handleRpc({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} });
    assert.equal(listRes.result.tools.length, TOOL_DEFINITIONS.length);
    assert.equal(listRes.result.tools.some((t) => /eval|exec|shell/i.test(t.name)), false);

    // Test fill_form call round-trip
    const formRes = await handleRpc({
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: {
        name: "browser_fill_form",
        arguments: {
          fields: [
            { ref: "e1", value: "alice@example.com" },
            { ref: "e2", value: "s3cr3t-pass" },
          ],
          submitRef: "e3",
        },
      },
    });
    assert.equal(formRes.result.isError, undefined);
    const parsedForm = JSON.parse(formRes.result.content[0].text);
    assert.equal(parsedForm.echoedTool, "browser_fill_form");

    // Test screenshot image block formatting
    const shotRes = await handleRpc({
      jsonrpc: "2.0",
      id: 4,
      method: "tools/call",
      params: { name: "browser_screenshot", arguments: {} },
    });
    assert.equal(shotRes.result.content[0].type, "image");
    assert.equal(shotRes.result.content[0].mimeType, "image/png");

    // Test compact snapshot text passthrough (zero redundant JSON wrapper)
    const snapRes = await handleRpc({
      jsonrpc: "2.0",
      id: 5,
      method: "tools/call",
      params: { name: "browser_snapshot", arguments: { selector: "main", compact: true } },
    });
    assert.equal(snapRes.result.isError, undefined);
    assert.match(snapRes.result.content[0].text, /^\[UNTRUSTED_PAGE_SNAPSHOT\]/);

    // Test single-turn workflow round-trip (including optional closeTabOnDone)
    const wfRes = await handleRpc({
      jsonrpc: "2.0",
      id: 6,
      method: "tools/call",
      params: {
        name: "browser_run_workflow",
        arguments: {
          closeTabOnDone: true,
          steps: [
            { action: "navigate", params: { url: "https://ip.net.coffee" } },
            { action: "wait_for", params: { delayMs: 300 } },
            { action: "read_page", params: { maxChars: 2000 } },
          ],
        },
      },
    });
    assert.equal(wfRes.result.isError, undefined);
    const parsedWf = JSON.parse(wfRes.result.content[0].text);
    assert.equal(parsedWf.echoedTool, "browser_run_workflow");
    assert.equal(parsedWf.echoedArgs.steps.length, 3);
    assert.equal(parsedWf.echoedArgs.closeTabOnDone, true);

    goodConn.socket.destroy();
  } finally {
    await bridge.stop();
  }
});

test("Resilience: server pushes JSON keepalive pings and callExtension waits during brief reconnect", async () => {
  const token = crypto.randomBytes(32).toString("hex");
  const validExtId = "abcdefghijklmnopabcdefghijklmnop";
  const bridge = new ExtensionBridge({
    port: 0,
    token,
    allowedExtensionId: validExtId,
    heartbeatIntervalMs: 60,
    heartbeatTimeoutMs: 400,
    reconnectGraceMs: 1500,
  });
  const port = await bridge.start();

  try {
    // 1. Call tool BEFORE extension is connected — should wait and succeed once extension connects 100ms later
    const pendingCall = bridge.callExtension("browser_list_tabs", {});

    await new Promise((r) => setTimeout(r, 100));
    const conn = await openRawUpgrade({ port, origin: `chrome-extension://${validExtId}` });
    assert.equal(conn.upgraded, true);

    let recvBuf = conn.head || Buffer.alloc(0);
    let serverPingCount = 0;
    let gotPingResolve;
    const gotServerPing = new Promise((r) => {
      gotPingResolve = r;
    });

    conn.socket.on("data", (chunk) => {
      recvBuf = Buffer.concat([recvBuf, chunk]);
      const parsed = decodeServerFrames(recvBuf);
      recvBuf = parsed.remaining;
      for (const frame of parsed.frames) {
        if (frame.opcode !== 0x1) continue;
        const msg = JSON.parse(frame.text);
        if (msg.type === "ping") {
          serverPingCount += 1;
          conn.socket.write(makeMaskedClientFrame(JSON.stringify({ type: "pong", ts: msg.ts })));
          if (serverPingCount >= 2) gotPingResolve(true);
        } else if (msg.type === "request") {
          conn.socket.write(
            makeMaskedClientFrame(
              JSON.stringify({
                type: "response",
                id: msg.id,
                ok: true,
                result: { ok: true, recoveredDuringGraceWindow: true, tool: msg.tool },
              })
            )
          );
        }
      }
    });

    conn.socket.write(makeMaskedClientFrame(JSON.stringify({ type: "auth", token, version: "1.3.3" })));

    const res = await pendingCall;
    assert.equal(res.ok, true);
    assert.equal(res.recoveredDuringGraceWindow, true);

    // 2. Verify server pushes at least 2 JSON keepalive pings and stays connected while client pongs
    await Promise.race([
      gotServerPing,
      new Promise((_, reject) => setTimeout(() => reject(new Error("Did not receive server JSON pings")), 1000)),
    ]);
    assert.ok(serverPingCount >= 2, `Expected >= 2 server JSON pings, got ${serverPingCount}`);
    assert.equal(bridge.getStatus().connected, true);

    conn.socket.destroy();
  } finally {
    await bridge.stop();
  }
});

test("Resilience: multi-profile conflict (4009), transport-only pong expiry, buffered upgrade head, and stop() cleanup", async () => {
  const token = crypto.randomBytes(32).toString("hex");
  const validExtId = "abcdefghijklmnopabcdefghijklmnop";
  const bridge = new ExtensionBridge({
    port: 0,
    token,
    allowedExtensionId: validExtId,
    heartbeatIntervalMs: 40,
    heartbeatTimeoutMs: 130,
    resumeGraceMs: 80,
    reconnectGraceMs: 200,
  });
  const port = await bridge.start();

  try {
    // 1. Profile A authenticates with a single coalesced upgrade + first frame (buffered head test)
    const connA = await openRawUpgrade({ port, origin: `chrome-extension://${validExtId}` });
    assert.equal(connA.upgraded, true);
    let bufA = connA.head || Buffer.alloc(0);
    let authAResolve;
    const authADone = new Promise((r) => {
      authAResolve = r;
    });
    let closedA = false;
    connA.socket.on("close", () => {
      closedA = true;
    });
    connA.socket.on("data", (chunk) => {
      bufA = Buffer.concat([bufA, chunk]);
      const parsed = decodeServerFrames(bufA);
      bufA = parsed.remaining;
      for (const f of parsed.frames) {
        if (f.opcode !== 0x1) continue;
        const msg = JSON.parse(f.text);
        if (msg.type === "auth_ok") authAResolve(msg);
        if (msg.type === "ping") {
          connA.socket.write(makeMaskedClientFrame(JSON.stringify({ type: "pong", probeId: msg.probeId, ts: msg.ts })));
        }
      }
    });
    connA.socket.write(
      makeMaskedClientFrame(
        JSON.stringify({ type: "auth", token, version: "1.3.3", instanceId: "profile-a", takeover: false })
      )
    );
    await authADone;
    assert.equal(bridge.getStatus().connected, true);

    // 2. Passive Profile B is rejected with 4009 without dropping Profile A
    const connB = await openRawUpgrade({ port, origin: `chrome-extension://${validExtId}` });
    let bufB = connB.head || Buffer.alloc(0);
    const bReply = await new Promise((resolve) => {
      connB.socket.on("data", (chunk) => {
        bufB = Buffer.concat([bufB, chunk]);
        const { frames } = decodeServerFrames(bufB);
        const tf = frames.find((f) => f.opcode === 0x1);
        if (tf) resolve(JSON.parse(tf.text));
      });
      connB.socket.write(
        makeMaskedClientFrame(
          JSON.stringify({ type: "auth", token, version: "1.3.3", instanceId: "profile-b", takeover: false })
        )
      );
    });
    assert.equal(bReply.type, "auth_error");
    assert.equal(bReply.code, 4009);
    assert.equal(closedA, false, "Profile A must remain connected on passive Profile B conflict");
    connB.socket.destroy();

    // 3. Explicit takeover by Profile B closes Profile A and takes ownership
    const connB2 = await openRawUpgrade({ port, origin: `chrome-extension://${validExtId}` });
    let bufB2 = connB2.head || Buffer.alloc(0);
    let authB2Resolve;
    const authB2Done = new Promise((r) => {
      authB2Resolve = r;
    });
    let closedB2 = false;
    connB2.socket.on("close", () => {
      closedB2 = true;
    });
    connB2.socket.on("data", (chunk) => {
      bufB2 = Buffer.concat([bufB2, chunk]);
      const parsed = decodeServerFrames(bufB2);
      bufB2 = parsed.remaining;
      for (const f of parsed.frames) {
        if (f.opcode === 0x1) {
          const msg = JSON.parse(f.text);
          if (msg.type === "auth_ok") authB2Resolve(msg);
          // Intentionally DO NOT reply with JSON pong — only send transport-level PONG (0xA)
        } else if (f.opcode === 0x9) {
          const pongMask = crypto.randomBytes(4);
          const pongHdr = Buffer.from([0x8a, 0x80, pongMask[0], pongMask[1], pongMask[2], pongMask[3]]);
          connB2.socket.write(pongHdr);
        }
      }
    });
    connB2.socket.write(
      makeMaskedClientFrame(
        JSON.stringify({ type: "auth", token, version: "1.3.3", instanceId: "profile-b", takeover: true })
      )
    );
    await authB2Done;

    // 4. Transport-only PONG without JSON application activity must expire and close Profile B
    await new Promise((r) => setTimeout(r, 260));
    assert.equal(bridge.getStatus().connected, false, "Unresponsive application must time out despite transport pongs");
    assert.equal(closedB2, true);
    connA.socket.destroy();
    connB2.socket.destroy();

    // 5. Unauthenticated socket is closed cleanly on bridge.stop()
    const unauth = await openRawUpgrade({ port, origin: `chrome-extension://${validExtId}` });
    let unauthClosed = false;
    unauth.socket.on("close", () => {
      unauthClosed = true;
    });
    unauth.socket.resume();
    await bridge.stop();
    await new Promise((r) => setTimeout(r, 60));
    assert.equal(unauthClosed, true, "stop() must close all unauthenticated sockets");
    unauth.socket.destroy();
  } finally {
    await bridge.stop();
  }
});

test("Service Worker state machine: Kill Switch enforcement, Disconnect race safety, auth gating, and approval cancellation", async () => {
  const localStore = {
    settings: { port: 18765, token: "a".repeat(64), autoConnect: true, permissionMode: "confirm" },
    killSwitchActive: false,
    instanceId: "test-profile-instance-0001",
  };
  const sessionStore = {};
  const alarms = new Map();
  const listeners = { onMessage: null, onFocusChanged: null, onAlarm: null };
  const sockets = [];
  let tabUpdateCalled = false;

  class MockWebSocket {
    static CONNECTING = 0;
    static OPEN = 1;
    static CLOSING = 2;
    static CLOSED = 3;
    constructor(url) {
      this.url = url;
      this.readyState = MockWebSocket.CONNECTING;
      this.sent = [];
      this._events = new Map();
      sockets.push(this);
    }
    addEventListener(ev, fn) {
      if (!this._events.has(ev)) this._events.set(ev, []);
      this._events.get(ev).push(fn);
    }
    emit(ev, payload) {
      for (const fn of this._events.get(ev) || []) fn(payload);
    }
    send(data) {
      this.sent.push(JSON.parse(data));
    }
    close(code = 1000, reason = "") {
      if (this.readyState === MockWebSocket.CLOSED) return;
      this.readyState = MockWebSocket.CLOSED;
      this.emit("close", { code, reason });
    }
  }

  const prevChrome = globalThis.chrome;
  const prevWs = globalThis.WebSocket;
  globalThis.WebSocket = MockWebSocket;
  globalThis.chrome = {
    runtime: {
      id: "abcdefghijklmnopabcdefghijklmnop",
      getManifest: () => ({ name: "Antigravity-Chrome", version: "1.3.3" }),
      getPlatformInfo: (cb) => cb?.({ os: "win" }),
      sendMessage: async () => {},
      onInstalled: { addListener: () => {} },
      onStartup: { addListener: () => {} },
      onConnect: { addListener: () => {} },
      onMessage: { addListener: (fn) => (listeners.onMessage = fn) },
    },
    sidePanel: { setPanelBehavior: async () => {} },
    action: {
      setIcon: async () => {},
      setBadgeText: async () => {},
      setBadgeBackgroundColor: async () => {},
      setBadgeTextColor: async () => {},
      setTitle: async () => {},
    },
    storage: {
      local: {
        get: async (q) => {
          if (typeof q === "string") return { [q]: localStore[q] };
          const out = {};
          for (const [k, def] of Object.entries(q || {})) out[k] = localStore[k] !== undefined ? localStore[k] : def;
          return out;
        },
        set: async (obj) => Object.assign(localStore, obj),
      },
      session: {
        get: async (q) => {
          const out = {};
          for (const [k, def] of Object.entries(q || {})) out[k] = sessionStore[k] !== undefined ? sessionStore[k] : def;
          return out;
        },
        set: async (obj) => Object.assign(sessionStore, obj),
      },
    },
    alarms: {
      get: async (name) => alarms.get(name) || null,
      create: async (name, info) => alarms.set(name, { name, ...info }),
      clear: async (name) => alarms.delete(name),
      onAlarm: { addListener: (fn) => (listeners.onAlarm = fn) },
    },
    windows: {
      WINDOW_ID_NONE: -1,
      getLastFocused: async () => ({ tabs: [] }),
      update: async () => {},
      onFocusChanged: { addListener: (fn) => (listeners.onFocusChanged = fn) },
    },
    tabs: {
      query: async () => [],
      get: async (id) => ({ id, url: "https://example.com", title: "Example", windowId: 1 }),
      update: async (id) => {
        tabUpdateCalled = true;
        return { id, url: "https://example.com", title: "Example" };
      },
      onRemoved: { addListener: () => {} },
    },
    tabGroups: { query: async () => [] },
    scripting: { executeScript: async () => [{ result: { ok: true } }] },
  };

  const sendMsg = (msg) =>
    new Promise((resolve) => {
      listeners.onMessage(msg, {}, resolve);
    });
  const tick = () => new Promise((r) => setImmediate(r));

  try {
    await import(`../extension/background/service-worker.js?test=${Date.now()}`);
    await tick();
    await tick();

    // 1. OPEN socket before auth_ok must NOT report connected and must ignore tool requests
    const bootWs = sockets[sockets.length - 1];
    assert.ok(bootWs, "Expected initial auto-connect socket");
    bootWs.readyState = MockWebSocket.OPEN;
    bootWs.emit("open");
    const preAuthState = await sendMsg({ type: "GET_STATE" });
    assert.equal(preAuthState.runtimeState.connected, false, "OPEN without auth_ok must NOT report connected");
    bootWs.emit("message", {
      data: JSON.stringify({ type: "request", id: "unauth-1", tool: "browser_switch_tab", args: { tabId: 1 } }),
    });
    await tick();
    assert.equal(tabUpdateCalled, false, "Tool request before auth_ok must be ignored");

    // 2. Authenticate and verify pending approval is cancelled on DISCONNECT (C3)
    bootWs.emit("message", { data: JSON.stringify({ type: "auth_ok", serverVersion: "1.3.3" }) });
    await tick();
    const authedState = await sendMsg({ type: "GET_STATE" });
    assert.equal(authedState.runtimeState.connected, true);

    bootWs.emit("message", {
      data: JSON.stringify({ type: "request", id: "req-1", tool: "browser_switch_tab", args: { tabId: 1 } }),
    });
    await tick();
    await tick();
    const pendingState = await sendMsg({ type: "GET_STATE" });
    assert.ok(pendingState.runtimeState.pendingApproval, "Expected pending approval in confirm mode");

    // Trigger DISCONNECT racing with windows.onFocusChanged (C2 + C3)
    const disconnectPromise = sendMsg({ type: "DISCONNECT" });
    listeners.onFocusChanged(1);
    await disconnectPromise;
    await tick();

    const afterDisconnect = await sendMsg({ type: "GET_STATE" });
    assert.equal(afterDisconnect.runtimeState.connected, false, "Disconnect must not be undone by focus event");
    assert.equal(afterDisconnect.runtimeState.manuallyDisconnected, true);
    assert.equal(afterDisconnect.runtimeState.pendingApproval, null, "Pending approval must be cleared on disconnect");
    await sendMsg({ type: "RESOLVE_APPROVAL", approvalId: pendingState.runtimeState.pendingApproval.id, approved: true });
    await tick();
    assert.equal(tabUpdateCalled, false, "Approved action must NOT execute after disconnect");

    // 3. Kill Switch must reject CONNECT until explicitly released (C1)
    await sendMsg({ type: "KILL_SWITCH" });
    const blockedConnect = await sendMsg({ type: "CONNECT" });
    assert.equal(blockedConnect.ok, false, "CONNECT must be rejected while Kill Switch is active");
    const stillKilled = await sendMsg({ type: "GET_STATE" });
    assert.equal(stillKilled.runtimeState.killSwitchActive, true);
    assert.equal(stillKilled.runtimeState.connected, false);

    // 4. RELEASE_KILL_SWITCH clears Kill Switch but keeps manuallyDisconnected until explicit CONNECT
    await sendMsg({ type: "RELEASE_KILL_SWITCH" });
    const afterRelease = await sendMsg({ type: "GET_STATE" });
    assert.equal(afterRelease.runtimeState.killSwitchActive, false);
    assert.equal(afterRelease.runtimeState.connected, false);
    assert.equal(afterRelease.runtimeState.manuallyDisconnected, true);

    // 5. Concurrent forced CONNECTs leave exactly ONE active non-closed socket (H2)
    const p1 = sendMsg({ type: "CONNECT" });
    const p2 = sendMsg({ type: "CONNECT" });
    await tick();
    const activeSockets = sockets.filter((s) => s.readyState !== MockWebSocket.CLOSED);
    assert.equal(activeSockets.length, 1, `Expected exactly 1 active socket, found ${activeSockets.length}`);
    activeSockets[0].readyState = MockWebSocket.OPEN;
    activeSockets[0].emit("open");
    activeSockets[0].emit("message", { data: JSON.stringify({ type: "auth_ok", serverVersion: "1.3.3" }) });
    const [r1, r2] = await Promise.all([p1, p2]);
    assert.equal(r2.ok, true);
    assert.ok(r1);

    // Clean up timers
    await sendMsg({ type: "DISCONNECT" });
  } finally {
    globalThis.chrome = prevChrome;
    globalThis.WebSocket = prevWs;
  }
});

test("Static Audit: Manifest V3 compliance, zero dependencies, valid PNG icons, zero eval/shell", () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
  assert.equal(pkg.dependencies, undefined, "Server must have zero third-party runtime dependencies");

  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, "extension", "manifest.json"), "utf8"));
  assert.equal(manifest.manifest_version, 3);
  assert.equal(manifest.action.default_popup, undefined, "Must not define default_popup when using openPanelOnActionClick");

  const forbiddenPerms = new Set([
    "debugger",
    "cookies",
    "downloads",
    "history",
    "bookmarks",
    "nativeMessaging",
    "management",
    "userScripts",
  ]);
  for (const p of manifest.permissions || []) {
    assert.equal(forbiddenPerms.has(p), false, `Forbidden high-risk permission declared: ${p}`);
  }

  // Verify PNG icons exist and match declared exact pixel dimensions (IHDR width/height)
  for (const size of [16, 48, 128]) {
    const iconRel = manifest.icons[String(size)];
    const iconPath = path.join(ROOT, "extension", iconRel);
    assert.equal(fs.existsSync(iconPath), true, `Missing icon: ${iconPath}`);
    const png = fs.readFileSync(iconPath);
    assert.equal(png.subarray(0, 8).toString("hex"), "89504e470d0a1a0a", "Invalid PNG signature");
    assert.equal(png.readUInt32BE(16), size, `Icon ${iconRel} width mismatch`);
    assert.equal(png.readUInt32BE(20), size, `Icon ${iconRel} height mismatch`);
  }

  // Verify zero eval / new Function / child_process in production code
  const prodFiles = [
    "server/index.mjs",
    "server/ws-bridge.mjs",
    "server/tools-schema.mjs",
    "extension/background/service-worker.js",
    "extension/background/dom-actions.js",
    "extension/sidepanel/sidepanel.js",
  ];
  for (const rel of prodFiles) {
    const src = fs.readFileSync(path.join(ROOT, rel), "utf8");
    assert.equal(/\beval\s*\(/.test(src), false, `Found eval() in ${rel}`);
    assert.equal(/new\s+Function\s*\(/.test(src), false, `Found new Function() in ${rel}`);
    assert.equal(/child_process/.test(src), false, `Found child_process in ${rel}`);
  }

  // Verify sidepanel HTML has zero inline scripts or inline event handlers
  const html = fs.readFileSync(path.join(ROOT, "extension", "sidepanel", "sidepanel.html"), "utf8");
  assert.equal(/<script(?![^>]*\bsrc=)[^>]*>/i.test(html), false, "Found inline <script> in sidepanel.html");
  assert.equal(/\son[a-z]+\s*=/i.test(html), false, "Found inline event handler attribute in sidepanel.html");
  assert.equal(TOOL_DEFINITIONS.length, 22, "Expected 22 structured MCP tools");
  assert.equal(fs.existsSync(path.join(ROOT, "AI_SETUP.md")), true, "Missing AI_SETUP.md");
  assert.equal(fs.existsSync(path.join(ROOT, "skill", "SKILL.md")), true, "Missing skill/SKILL.md");
  assert.equal(fs.existsSync(path.join(ROOT, "docs", "README_EN.md")), true, "Missing English README");
  assert.equal(fs.existsSync(path.join(ROOT, "docs", "assets", "banner.svg")), true, "Missing Hero Banner SVG");
  assert.equal(fs.existsSync(path.join(ROOT, "docs", "assets", "architecture.svg")), true, "Missing Architecture SVG");
  assert.equal(fs.existsSync(path.join(ROOT, "docs", "assets", "sidepanel-preview.svg")), true, "Missing Side Panel Preview SVG");
  assert.equal(fs.existsSync(path.join(ROOT, "docs", "assets", "en", "banner.svg")), true, "Missing EN Hero Banner SVG");
  assert.equal(fs.existsSync(path.join(ROOT, "docs", "assets", "en", "sidepanel-preview.svg")), true, "Missing EN Side Panel Preview SVG");

  // Verify v1.3 tab lifecycle & domain policy invariants exist in service worker and Side Panel
  const swSrc = fs.readFileSync(path.join(ROOT, "extension", "background", "service-worker.js"), "utf8");
  const wsBridgeSrc = fs.readFileSync(path.join(ROOT, "server", "ws-bridge.mjs"), "utf8");
  assert.equal(manifest.minimum_chrome_version, "120", "Expected minimum_chrome_version 120 for 30s MV3 alarm + WS keepalive");
  assert.match(wsBridgeSrc, /setKeepAlive\?\.\(true,\s*15_000\)/, "Expected TCP keepalive on upgraded WS socket");
  assert.match(wsBridgeSrc, /_waitForActiveClient/, "Expected reconnect grace waiter in ws-bridge.mjs");
  assert.match(wsBridgeSrc, /createWsFrameParser/, "Expected separated parser start() in ws-bridge.mjs");
  assert.match(swSrc, /autoConnect:\s*true/, "Expected default autoConnect: true in service-worker.js");
  assert.match(swSrc, /PONG_WAIT_MS\s*=\s*10_000/, "Expected per-ping RTT pong wait timeout in service-worker.js");
  assert.match(swSrc, /HANDSHAKE_TIMEOUT_MS\s*=\s*10_000/, "Expected unified handshake deadline in service-worker.js");
  assert.match(swSrc, /connectionEpoch/, "Expected connection epoch ownership coordinator in service-worker.js");
  assert.match(swSrc, /ensureReconnectAlarm/, "Expected idempotent alarm scheduler in service-worker.js");
  assert.match(swSrc, /sendPingProbe/, "Expected proactive ping probe helper in service-worker.js");
  assert.match(swSrc, /scheduleQuickReconnect/, "Expected immediate backoff reconnect in service-worker.js");
  assert.match(swSrc, /maxAiTabs:\s*3/, "Expected default maxAiTabs: 3 in service-worker.js");
  assert.match(swSrc, /idleCloseMinutes:\s*0/, "Expected default idleCloseMinutes: 0 in service-worker.js");
  assert.match(swSrc, /backgroundTabs:\s*false/, "Expected default backgroundTabs: false in service-worker.js");
  assert.match(swSrc, /domainPolicyMode:\s*"denylist"/, "Expected default domainPolicyMode in service-worker.js");
  assert.match(swSrc, /CLOSE_AI_TABS/, "Expected CLOSE_AI_TABS message handler in service-worker.js");
  assert.match(html, /id="select-max-tabs"/, "Expected max AI tabs control in sidepanel.html");
  assert.match(html, /id="select-idle-close"/, "Expected idle auto-close control in sidepanel.html");
  assert.match(html, /id="btn-close-ai-tabs"/, "Expected one-click close AI tabs button in sidepanel.html");
  assert.match(html, /id="chk-bg-tabs"/, "Expected background tabs toggle in sidepanel.html");
  assert.match(html, /id="select-domain-mode"/, "Expected domain policy mode selector in sidepanel.html");
});
