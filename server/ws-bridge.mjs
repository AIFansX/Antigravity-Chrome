/**
 * Zero-dependency, security-hardened RFC 6455 WebSocket bridge server.
 *
 * Security & reliability controls:
 * 1. Strictly binds to 127.0.0.1 only (never 0.0.0.0 or public interfaces).
 * 2. Host header verification (prevents DNS Rebinding).
 * 3. Strict Origin header verification (only chrome-extension://<32-char-id>,
 *    optionally pinned to a single ALLOWED_EXTENSION_ID — blocks all web page CSRF).
 * 4. First-frame 256-bit Pairing Token authentication via crypto.timingSafeEqual
 *    (never passed in URL query strings; 5s auth timeout).
 * 5. Bounded message frames (16 MB max, 1024 fragments max) and isolated parser error handling.
 * 6. Separate transport vs. application heartbeat tracking with sleep/wake resume grace,
 *    per-profile ownership conflict detection (close code 4009), and full shutdown cleanup.
 */
import crypto from "node:crypto";
import http from "node:http";

const WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
const MAX_FRAME_BYTES = 16 * 1024 * 1024;
const MAX_FRAGMENTS = 1024;
const MAX_PENDING_REQUESTS = 32;
const MAX_CONNECT_WAITERS = 32;
const AUTH_TIMEOUT_MS = 5000;
const CHROME_EXT_ORIGIN_RE = /^chrome-extension:\/\/([a-p]{32})$/;
const WS_KEY_RE = /^[A-Za-z0-9+/]{22}==$/;

export function timingSafeTokenEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length === 0 || bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function validateUpgradeHeaders(req, { port, allowedExtensionId = "" }) {
  const rawHost = String(req.headers.host || "").trim().toLowerCase();
  const validHosts = new Set([`127.0.0.1:${port}`, `localhost:${port}`]);
  if (!validHosts.has(rawHost)) {
    return { ok: false, status: 403, reason: "Invalid Host header (DNS rebinding protection)." };
  }

  let url;
  try {
    url = new URL(req.url || "/", `http://127.0.0.1:${port}`);
  } catch {
    return { ok: false, status: 400, reason: "Malformed request URL." };
  }
  if (url.pathname !== "/bridge") {
    return { ok: false, status: 404, reason: "Not Found." };
  }
  if (url.search && url.search.length > 0) {
    return {
      ok: false,
      status: 400,
      reason: "Query parameters are not allowed on /bridge (send auth token in first WebSocket frame).",
    };
  }

  const origin = String(req.headers.origin || "").trim();
  const match = origin.match(CHROME_EXT_ORIGIN_RE);
  if (!match) {
    return { ok: false, status: 403, reason: "Forbidden Origin: only Chrome extensions may connect." };
  }
  const extensionId = match[1];
  if (allowedExtensionId && extensionId !== allowedExtensionId.trim().toLowerCase()) {
    return { ok: false, status: 403, reason: "Extension ID does not match CHROME_MCP_EXTENSION_ID." };
  }

  const upgrade = String(req.headers.upgrade || "").toLowerCase();
  const wsKey = String(req.headers["sec-websocket-key"] || "").trim();
  const wsVersion = String(req.headers["sec-websocket-version"] || "13").trim();
  if (upgrade !== "websocket" || !wsKey || (wsVersion && wsVersion !== "13")) {
    return { ok: false, status: 400, reason: "Invalid WebSocket upgrade headers." };
  }

  return { ok: true, extensionId, wsKey, strictKeyValid: WS_KEY_RE.test(wsKey) };
}

function encodeWsFrame(opcode, payloadBuf) {
  const payload = Buffer.isBuffer(payloadBuf) ? payloadBuf : Buffer.from(String(payloadBuf || ""), "utf8");
  const len = payload.length;
  let header;
  if (len < 126) {
    header = Buffer.allocUnsafe(2);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.allocUnsafe(4);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.allocUnsafe(10);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, payload]);
}

function createWsFrameParser(socket, { onText, onTransportActivity, onClose }) {
  let buffer = Buffer.alloc(0);
  let fragOpcode = 0;
  let fragChunks = [];
  let fragBytes = 0;
  let closed = false;
  let started = false;

  const sendFrame = (opcode, payload) => {
    if (closed || socket.destroyed) return false;
    try {
      socket.write(encodeWsFrame(opcode, payload));
      return true;
    } catch {
      return false;
    }
  };

  const close = (code = 1000, reason = "") => {
    if (closed) return;
    closed = true;
    clearInterval(pingTimer);
    try {
      const reasonBuf = Buffer.from(String(reason || "").slice(0, 100), "utf8");
      const body = Buffer.allocUnsafe(2 + reasonBuf.length);
      body.writeUInt16BE(code, 0);
      reasonBuf.copy(body, 2);
      if (!socket.destroyed) socket.write(encodeWsFrame(0x8, body));
    } catch {}
    try {
      socket.end();
      socket.destroy();
    } catch {}
    try {
      onClose?.();
    } catch {}
  };

  const pingTimer = setInterval(() => {
    sendFrame(0x9, Buffer.from("keepalive"));
  }, 15_000);
  pingTimer.unref?.();

  const processFrames = () => {
    try {
      while (!closed && buffer.length >= 2) {
        const b0 = buffer[0];
        const b1 = buffer[1];
        const fin = (b0 & 0x80) !== 0;
        const rsv = b0 & 0x70;
        const opcode = b0 & 0x0f;
        const masked = (b1 & 0x80) !== 0;

        if (rsv !== 0) {
          close(1002, "Reserved WebSocket frame bits must be 0");
          return;
        }
        // RFC 6455 section 5.1: client-to-server frames MUST be masked
        if (!masked) {
          close(1002, "Client frames must be masked");
          return;
        }

        let payloadLen = b1 & 0x7f;
        let offset = 2;

        if (payloadLen === 126) {
          if (buffer.length < 4) return;
          payloadLen = buffer.readUInt16BE(2);
          offset = 4;
        } else if (payloadLen === 127) {
          if (buffer.length < 10) return;
          const bigLen = buffer.readBigUInt64BE(2);
          if (bigLen > BigInt(MAX_FRAME_BYTES)) {
            close(1009, "Message too big");
            return;
          }
          payloadLen = Number(bigLen);
          offset = 10;
        }

        // RFC 6455 section 5.5: control frames must not be fragmented and <= 125 bytes
        if (opcode >= 0x8 && (!fin || payloadLen > 125)) {
          close(1002, "Invalid control frame");
          return;
        }

        if (payloadLen > MAX_FRAME_BYTES) {
          close(1009, "Message too big");
          return;
        }

        if (buffer.length < offset + 4 + payloadLen) return;

        const mask = buffer.subarray(offset, offset + 4);
        const dataStart = offset + 4;
        const payload = Buffer.allocUnsafe(payloadLen);
        for (let i = 0; i < payloadLen; i += 1) {
          payload[i] = buffer[dataStart + i] ^ mask[i & 3];
        }
        buffer = buffer.subarray(dataStart + payloadLen);

        onTransportActivity?.();

        if (opcode === 0x8) {
          close(1000);
          return;
        }
        if (opcode === 0x9) {
          sendFrame(0xA, payload);
          continue;
        }
        if (opcode === 0xA) {
          continue;
        }
        if (opcode === 0x1 || opcode === 0x2) {
          if (fragOpcode !== 0) {
            close(1002, "Unexpected new data frame during fragmentation");
            return;
          }
          if (fin) {
            if (opcode === 0x1) onText(payload.toString("utf8"));
          } else {
            fragOpcode = opcode;
            fragChunks = [payload];
            fragBytes = payload.length;
          }
        } else if (opcode === 0x0) {
          if (!fragOpcode) {
            close(1002, "Unexpected continuation frame");
            return;
          }
          fragChunks.push(payload);
          fragBytes += payload.length;
          if (fragChunks.length > MAX_FRAGMENTS || fragBytes > MAX_FRAME_BYTES) {
            close(1009, "Fragmented message too big");
            return;
          }
          if (fin) {
            const full = Buffer.concat(fragChunks, fragBytes);
            const doneOp = fragOpcode;
            fragChunks = [];
            fragBytes = 0;
            fragOpcode = 0;
            if (doneOp === 0x1) onText(full.toString("utf8"));
          }
        } else {
          close(1002, "Unsupported opcode");
          return;
        }
      }
      if (!closed && buffer.length > MAX_FRAME_BYTES + 1024) {
        close(1009, "Buffer limit exceeded");
      }
    } catch {
      close(1011, "Frame handler error");
    }
  };

  socket.on("data", (chunk) => {
    if (closed) return;
    buffer = buffer.length > 0 ? Buffer.concat([buffer, chunk]) : chunk;
    processFrames();
  });
  socket.on("close", () => close(1000));
  socket.on("error", () => close(1006));

  return {
    get closed() {
      return closed;
    },
    start(initialHead) {
      if (started || closed) return;
      started = true;
      if (initialHead && initialHead.length > 0) {
        buffer = buffer.length > 0 ? Buffer.concat([Buffer.from(initialHead), buffer]) : Buffer.from(initialHead);
        processFrames();
      }
    },
    sendJson(obj) {
      return sendFrame(0x1, Buffer.from(JSON.stringify(obj), "utf8"));
    },
    close,
  };
}

export class ExtensionBridge {
  constructor({
    port = 18765,
    token,
    allowedExtensionId = "",
    heartbeatIntervalMs = 15_000,
    heartbeatTimeoutMs = 45_000,
    resumeGraceMs = 10_000,
    reconnectGraceMs = 15_000,
    logger = () => {},
  }) {
    if (!token || typeof token !== "string" || token.length < 16) {
      throw new Error("ExtensionBridge requires a pairing token of at least 16 characters.");
    }
    this.port = port;
    this.token = token;
    this.allowedExtensionId = allowedExtensionId;
    this.heartbeatIntervalMs = heartbeatIntervalMs;
    this.heartbeatTimeoutMs = heartbeatTimeoutMs;
    this.resumeGraceMs = resumeGraceMs;
    this.reconnectGraceMs = reconnectGraceMs;
    this.logger = logger;
    this.httpServer = null;
    this.stopping = false;
    this.stopPromise = null;
    this.allClients = new Set();
    this.activeClient = null;
    this.activeInstanceId = "";
    this.activeExtensionId = "";
    this.activeExtensionVersion = "";
    this.connectedAt = null;
    this.connectionGeneration = 0;
    this.lastAppActivityAt = 0;
    this.pending = new Map();
    this.connectWaiters = new Set();
    this.requestSeq = 0;
    this.probeSeq = 0;
  }

  _notifyConnectedWaiters(connected = true) {
    for (const waiter of this.connectWaiters) {
      clearTimeout(waiter.timer);
      this.connectWaiters.delete(waiter);
      waiter.resolve(connected);
    }
  }

  _rejectPendingForClient(client, reason) {
    for (const [id, waiter] of this.pending) {
      if (!client || waiter.client === client) {
        clearTimeout(waiter.timer);
        this.pending.delete(id);
        waiter.reject(new Error(reason));
      }
    }
  }

  _waitForActiveClient(waitMs) {
    if (this.stopping) return Promise.resolve(false);
    if (this.activeClient && !this.activeClient.closed) {
      return Promise.resolve(true);
    }
    if (!waitMs || waitMs <= 0 || this.connectWaiters.size >= MAX_CONNECT_WAITERS) {
      return Promise.resolve(false);
    }
    return new Promise((resolve) => {
      const waiter = {
        resolve,
        timer: setTimeout(() => {
          this.connectWaiters.delete(waiter);
          resolve(false);
        }, waitMs),
      };
      waiter.timer.unref?.();
      this.connectWaiters.add(waiter);
    });
  }

  getStatus() {
    const connected = Boolean(this.activeClient && !this.activeClient.closed);
    return {
      connected,
      port: this.port,
      extensionId: this.activeExtensionId || null,
      extensionVersion: this.activeExtensionVersion || null,
      connectedAt: this.connectedAt,
      connectionGeneration: this.connectionGeneration,
      lastApplicationActivityAt: this.lastAppActivityAt ? new Date(this.lastAppActivityAt).toISOString() : null,
      pendingRequestCount: this.pending.size,
    };
  }

  async start() {
    if (this.httpServer) return this.port;
    this.stopping = false;
    this.stopPromise = null;

    const server = http.createServer((req, res) => {
      res.writeHead(404, {
        "content-type": "application/json; charset=utf-8",
        "x-content-type-options": "nosniff",
        "cache-control": "no-store",
      });
      res.end(JSON.stringify({ ok: false, error: "WebSocket upgrade required on /bridge." }));
    });

    server.on("upgrade", (req, socket, head) => {
      if (this.stopping) {
        socket.write("HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\nBridge shutting down.");
        socket.destroy();
        return;
      }

      const actualPort = server.address()?.port ?? this.port;
      const check = validateUpgradeHeaders(req, {
        port: actualPort,
        allowedExtensionId: this.allowedExtensionId,
      });
      if (!check.ok) {
        this.logger(`[security] Rejected upgrade (${check.status}): ${check.reason}`);
        socket.write(
          `HTTP/1.1 ${check.status} Rejected\r\nContent-Type: text/plain\r\nConnection: close\r\n\r\n${check.reason}`
        );
        socket.destroy();
        return;
      }

      const accept = crypto.createHash("sha1").update(check.wsKey + WS_GUID).digest("base64");
      socket.setTimeout?.(0);
      socket.setNoDelay?.(true);
      socket.setKeepAlive?.(true, 15_000);
      socket.write(
        "HTTP/1.1 101 Switching Protocols\r\n" +
          "Upgrade: websocket\r\n" +
          "Connection: Upgrade\r\n" +
          `Sec-WebSocket-Accept: ${accept}\r\n\r\n`
      );

      let authenticated = false;
      let lastAppActivityAt = Date.now();
      let appPingTimer = null;
      let expectedNextPingAt = 0;
      let resumeRecoveryStartedAt = 0;
      let resumeRecoveryDeadlineAt = 0;
      let ws = null;

      const stopAppPing = () => {
        if (appPingTimer) {
          clearInterval(appPingTimer);
          appPingTimer = null;
        }
      };

      const authTimer = setTimeout(() => {
        if (!authenticated && ws) {
          this.logger(`[security] Disconnected unauthenticated client (${check.extensionId}) after timeout.`);
          ws.close(4001, "Authentication timeout");
        }
      }, AUTH_TIMEOUT_MS);
      authTimer.unref?.();

      ws = createWsFrameParser(socket, {
        onTransportActivity: () => {
          // Transport-level PONG proves TCP/WS socket liveness only; it does NOT refresh application heartbeat.
        },
        onText: (text) => {
          if (this.stopping) {
            ws.close(1001, "Server shutting down");
            return;
          }

          let msg;
          try {
            msg = JSON.parse(text);
          } catch {
            ws.close(1003, "Invalid JSON");
            return;
          }
          if (!msg || typeof msg !== "object" || Array.isArray(msg)) {
            ws.close(1003, "Invalid protocol message");
            return;
          }

          if (!authenticated) {
            clearTimeout(authTimer);
            if (msg.type !== "auth" || !timingSafeTokenEqual(msg.token, this.token)) {
              this.logger(`[security] Invalid pairing token from extension ${check.extensionId}.`);
              ws.sendJson({ type: "auth_error", error: "Invalid pairing token." });
              ws.close(4003, "Invalid pairing token");
              return;
            }

            const incomingInstanceId =
              typeof msg.instanceId === "string" ? msg.instanceId.trim().slice(0, 64) : "";
            const wantsTakeover = msg.takeover === true;

            if (this.activeClient && this.activeClient !== ws && !this.activeClient.closed) {
              const differentProfile =
                Boolean(this.activeInstanceId && incomingInstanceId && this.activeInstanceId !== incomingInstanceId);
              if (differentProfile && !wantsTakeover) {
                this.logger(
                  `[bridge] Rejected passive reconnect from secondary profile (${incomingInstanceId}) while primary profile (${this.activeInstanceId}) is active.`
                );
                ws.sendJson({
                  type: "auth_error",
                  code: 4009,
                  error: "Another Chrome profile is already connected. Click Connect to take over.",
                });
                ws.close(4009, "Another Chrome profile is already connected");
                return;
              }

              const old = this.activeClient;
              this.activeClient = null;
              this.activeInstanceId = "";
              this._rejectPendingForClient(old, "Chrome extension reconnected while executing command.");
              old.close(
                differentProfile ? 4009 : 1000,
                differentProfile
                  ? "Session taken over by another Chrome profile"
                  : "Superseded by newer extension connection"
              );
            }

            authenticated = true;
            lastAppActivityAt = Date.now();
            this.activeClient = ws;
            this.activeInstanceId = incomingInstanceId;
            this.activeExtensionId = check.extensionId;
            this.activeExtensionVersion = String(msg.version || "unknown").slice(0, 32);
            this.connectedAt = new Date().toISOString();
            this.connectionGeneration += 1;
            this.lastAppActivityAt = lastAppActivityAt;

            this.logger(
              `[bridge] Authenticated Chrome extension ${check.extensionId} (v${this.activeExtensionVersion}, gen=${this.connectionGeneration}).`
            );
            ws.sendJson({
              type: "auth_ok",
              serverVersion: "1.3.3",
              port: actualPort,
              generation: this.connectionGeneration,
            });

            // Server-driven JSON keepalive resets Chrome MV3's 30s idle timer reliably
            // and separates application health from transport-only PONG frames.
            if (this.heartbeatIntervalMs > 0) {
              expectedNextPingAt = Date.now() + this.heartbeatIntervalMs;
              appPingTimer = setInterval(() => {
                if (this.stopping || this.activeClient !== ws || ws.closed) {
                  stopAppPing();
                  return;
                }
                const now = Date.now();
                const scheduleLagMs = now - expectedNextPingAt;
                expectedNextPingAt = now + this.heartbeatIntervalMs;

                // Detect OS sleep/wake scheduling jump: grant a fresh recovery probe before closing
                if (scheduleLagMs > this.heartbeatIntervalMs) {
                  resumeRecoveryStartedAt = now;
                  resumeRecoveryDeadlineAt = now + Math.min(this.resumeGraceMs, Math.max(this.heartbeatTimeoutMs, 1000));
                  ws.sendJson({ type: "ping", probeId: ++this.probeSeq, ts: now, resumeProbe: true });
                  return;
                }

                if (resumeRecoveryDeadlineAt > 0) {
                  if (lastAppActivityAt >= resumeRecoveryStartedAt) {
                    resumeRecoveryStartedAt = 0;
                    resumeRecoveryDeadlineAt = 0;
                  } else if (now < resumeRecoveryDeadlineAt) {
                    return;
                  } else {
                    resumeRecoveryStartedAt = 0;
                    resumeRecoveryDeadlineAt = 0;
                    this.logger("[bridge] Chrome extension failed post-resume heartbeat probe; closing stale socket.");
                    ws.close(1001, "Heartbeat timeout");
                    return;
                  }
                }

                if (this.heartbeatTimeoutMs > 0 && now - lastAppActivityAt > this.heartbeatTimeoutMs) {
                  this.logger("[bridge] Chrome extension application heartbeat timed out; closing stale socket.");
                  ws.close(1001, "Heartbeat timeout");
                  return;
                }

                ws.sendJson({ type: "ping", probeId: ++this.probeSeq, ts: now });
              }, this.heartbeatIntervalMs);
              appPingTimer.unref?.();
            }

            this._notifyConnectedWaiters(true);
            return;
          }

          lastAppActivityAt = Date.now();
          resumeRecoveryDeadlineAt = 0;
          if (this.activeClient === ws) {
            this.lastAppActivityAt = lastAppActivityAt;
          }

          if (msg.type === "ping") {
            ws.sendJson({
              type: "pong",
              ...(msg.probeId !== undefined ? { probeId: msg.probeId } : {}),
              ts: msg.ts ?? Date.now(),
            });
            return;
          }

          if (msg.type === "pong") {
            return;
          }

          if (msg.type === "response" && msg.id != null) {
            const waiter = this.pending.get(String(msg.id));
            if (waiter && waiter.client === ws) {
              clearTimeout(waiter.timer);
              this.pending.delete(String(msg.id));
              if (msg.ok) {
                waiter.resolve(msg.result);
              } else {
                waiter.reject(new Error(String(msg.error || "Extension command failed.")));
              }
            }
          }
        },
        onClose: () => {
          clearTimeout(authTimer);
          stopAppPing();
          this.allClients.delete(ws);
          this._rejectPendingForClient(ws, "Chrome extension disconnected while executing command.");
          if (this.activeClient === ws) {
            this.activeClient = null;
            this.activeInstanceId = "";
            this.activeExtensionId = "";
            this.activeExtensionVersion = "";
            this.connectedAt = null;
            this.logger("[bridge] Chrome extension disconnected.");
          }
        },
      });

      this.allClients.add(ws);
      ws.start(head);
    });

    await new Promise((resolve, reject) => {
      server.once("error", reject);
      // STRICT SECURITY INVARIANT: Bind ONLY to 127.0.0.1 loopback.
      server.listen(this.port, "127.0.0.1", () => {
        server.off("error", reject);
        resolve();
      });
    });

    this.httpServer = server;
    this.port = server.address().port;
    return this.port;
  }

  async callExtension(tool, args = {}, { timeoutMs = 35_000, waitForConnectMs = this.reconnectGraceMs } = {}) {
    if (this.stopping) {
      throw new Error("Bridge server is shutting down.");
    }
    if (this.pending.size >= MAX_PENDING_REQUESTS) {
      throw new Error("Too many concurrent browser commands in flight. Please retry shortly.");
    }
    if (!this.activeClient || this.activeClient.closed) {
      await this._waitForActiveClient(waitForConnectMs);
    }
    if (this.stopping) {
      throw new Error("Bridge server is shutting down.");
    }
    const client = this.activeClient;
    if (!client || client.closed) {
      throw new Error(
        "Antigravity-Chrome extension is not connected. Open Chrome, click the Antigravity-Chrome icon to open the Side Panel, paste your Pairing Token, and click Connect."
      );
    }
    const id = String(++this.requestSeq);
    return await new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`Extension tool "${tool}" timed out after ${timeoutMs}ms.`));
      }, timeoutMs);
      timer.unref?.();

      this.pending.set(id, { resolve, reject, timer, client });
      const sent = client.sendJson({
        type: "request",
        id,
        tool,
        args,
      });
      if (!sent) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(new Error("Failed to send command to Chrome extension."));
      }
    });
  }

  async stop() {
    if (this.stopPromise) return await this.stopPromise;
    this.stopping = true;
    this.stopPromise = (async () => {
      this._notifyConnectedWaiters(false);
      this._rejectPendingForClient(null, "Bridge server shutting down.");
      for (const client of Array.from(this.allClients)) {
        client.close(1001, "Server shutting down");
      }
      this.allClients.clear();
      this.activeClient = null;
      this.activeInstanceId = "";
      this.activeExtensionId = "";
      this.activeExtensionVersion = "";
      this.connectedAt = null;
      if (this.httpServer) {
        const srv = this.httpServer;
        this.httpServer = null;
        await new Promise((resolve) => srv.close(() => resolve()));
      }
    })();
    return await this.stopPromise;
  }
}
