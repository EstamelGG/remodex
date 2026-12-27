// Optional second relay for already paired devices. Never share the primary
// pairing room, QR code, notification secret or bootstrap permission with it.
const { randomUUID } = require("node:crypto");
const fs = require("node:fs");
const WebSocket = require("ws");
const { normalizePrivateRelay, relaySettingsStore } = require("./private-relay-settings");

function createPrivateRelay({ registrationHeaders, onMessage, onDisconnect, onChange, ...options }) {
  const store = relaySettingsStore(options);
  const { file } = store;
  let credentialId;
  let token = "";
  let authFailed = false;
  let address = "";
  let socket = null;
  let timer = null;
  let failures = 0;
  let stopped = false;

  function status() {
    return {
      privateRelay: address, privateRelayReady: socket?.readyState === WebSocket.OPEN,
      privateRelayAuthFailed: authFailed, privateRelayHasToken: Boolean(credentialId),
    };
  }

  function connect() {
    if (stopped || !address || (credentialId && !token)) return;
    const room = randomUUID();
    let ws;
    try {
      const headers = registrationHeaders();
      if (token) headers.Authorization = "Bearer " + token;
      ws = new WebSocket(address + "/" + room, {
        headers, handshakeTimeout: 6000, maxPayload: 16 * 1024 * 1024,
      });
    } catch {
      // A malformed local setting must not terminate the shared or direct connection.
      onChange();
      return;
    }
    socket = ws;
    let alive = true;
    const heartbeat = setInterval(() => {
      if (ws.readyState !== WebSocket.OPEN) return;
      if (!alive) return ws.terminate();
      alive = false;
      ws.ping();
    }, 30000);
    heartbeat.unref();
    const peer = {
      privateRoom: room,
      send(text) {
        if (ws.readyState !== WebSocket.OPEN) return false;
        ws.send(text);
        return true;
      },
    };
    ws.on("pong", () => { alive = true; });
    ws.on("open", () => {
      if (socket !== ws) return ws.terminate();
      failures = 0;
      authFailed = false;
      onChange();
    });
    ws.on("message", (data) => {
      if (socket === ws) onMessage(data.toString("utf8"), peer);
    });
    ws.on("unexpected-response", (_req, response) => {
      if (socket === ws) authFailed = [401, 403].includes(response.statusCode);
      response.destroy();
      ws.terminate();
    });
    ws.on("error", () => ws.terminate());
    ws.on("close", () => {
      clearInterval(heartbeat);
      onDisconnect(peer);
      if (socket !== ws || stopped) return;
      socket = null;
      onChange();
      timer = setTimeout(connect, Math.min(30000, 1000 * 2 ** Math.min(failures++, 5)));
      timer.unref();
    });
  }

  function reset() {
    clearTimeout(timer);
    const old = socket;
    socket = null;
    old?.terminate();
    failures = 0;
    connect();
    onChange();
  }

  function reload() {
    if (stopped) return;
    let next;
    try {
      next = store.read();
      if (address === next.url && credentialId === next.credentialId && (!credentialId || token)) return;
      token = store.token(next);
    } catch {
      // Never downgrade a Keychain failure to anonymous access.
      clearTimeout(timer);
      const old = socket;
      socket = null;
      old?.terminate();
      token = "";
      authFailed = true;
      onChange();
      timer = setTimeout(reload, 30000);
      timer.unref();
      return;
    }
    address = next.url;
    credentialId = next.credentialId;
    authFailed = false;
    reset();
  }

  return {
    start() {
      fs.watchFile(file, { interval: 1500, persistent: false }, reload);
      reload();
    },
    status,
    // Only used by the encrypted, non-replayable settings exchange.
    sync(params) {
      const next = params.url === undefined ? store.read() : store.save(params.url, params.token);
      const result = { url: next.url, revision: next.credentialId || "" };
      if (next.credentialId && next.credentialId !== params.revision) {
        result.token = next.credentialId === credentialId && token ? token : store.token(next);
      }
      return { ...result, ready: address === next.url && credentialId === next.credentialId && status().privateRelayReady,
        authFailed: authFailed && address === next.url && credentialId === next.credentialId };
    },
    save(value) {
      return store.save(value).url;
    },
    refreshRegistration() {
      if (address) reset();
    },
    stop() {
      stopped = true;
      fs.unwatchFile(file, reload);
      clearTimeout(timer);
      socket?.terminate();
    },
  };
}

module.exports = { createPrivateRelay, normalizePrivateRelay };
