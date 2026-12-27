// Advertise a stable device fingerprint. Neither Bonjour nor the URL contains a pairing secret.
const { spawn } = require("node:child_process");
const { createHash } = require("node:crypto");
const { networkInterfaces } = require("node:os");
const { isIPv4 } = require("node:net");
const { WebSocket, WebSocketServer } = require("ws");

const LAN_PORT = 19876;

function isPrivateAddress(address) {
  if (!isIPv4(address)) return false;
  const [a, b] = address.split(".").map(Number);
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

function isLocalPeer(address, local, mask) {
  if (!isPrivateAddress(address) || !isPrivateAddress(local) || !isIPv4(mask)) return false;
  const peer = address.split(".");
  const host = local.split(".");
  return mask.split(".").every((part, i) => (peer[i] & part) === (host[i] & part));
}

function advertise(publicKey, port) {
  const fingerprint = createHash("sha256").update(Buffer.from(publicKey, "base64"))
    .digest("hex").slice(0, 12).toUpperCase();
  return spawn("/usr/bin/dns-sd", [
    "-R", "Remodex-" + fingerprint, "_remodex._tcp", "local.", String(port),
  ], { stdio: "ignore" });
}

function startLANServer({ publicKey, onMessage, onDisconnect }) {
  const listeners = new Map();
  let advertisement = null;
  let stopped = false;

  function publish() {
    if (stopped || advertisement || ![...listeners.values()].some(({ server }) => server.address())) return;
    const child = advertise(publicKey, LAN_PORT);
    advertisement = child;
    child.on("error", () => console.warn("[remodex] Bonjour publication unavailable"));
    child.on("close", () => {
      if (advertisement === child) advertisement = null;
    });
  }

  function stopListener(address) {
    const listener = listeners.get(address);
    if (!listener) return;
    listeners.delete(address);
    for (const socket of listener.server.clients) socket.terminate();
    listener.server.close();
  }

  // Track DHCP changes without restarting Codex or rebinding the relay.
  function refresh() {
    const interfaces = new Map();
    for (const [name, addresses] of Object.entries(networkInterfaces())) {
      if (!/^en\d+$/.test(name)) continue;
      for (const { address, netmask, internal } of addresses) {
        if (!internal && isPrivateAddress(address)) interfaces.set(address, netmask);
      }
    }
    for (const [address, listener] of listeners) {
      if (listener.netmask !== interfaces.get(address)) stopListener(address);
    }
    for (const [address, netmask] of interfaces) {
      if (listeners.has(address)) continue;
      const server = new WebSocketServer({
        host: address, port: LAN_PORT, path: "/direct", maxPayload: 16 * 1024 * 1024,
        verifyClient: ({ req, origin }) => !origin && server.clients.size < 6
          && isLocalPeer(req.socket.remoteAddress, address, netmask),
      });
      listeners.set(address, { server, netmask });
      server.on("listening", publish);
      server.on("error", (error) => {
        console.warn("[remodex] LAN listener unavailable:", error.code);
        if (listeners.get(address)?.server === server) stopListener(address);
      });
      server.on("connection", (socket) => {
        const timeout = setTimeout(() => socket.terminate(), 10000);
        let authenticated = false;
        let alive = true;
        const heartbeat = setInterval(() => {
          if (!alive) return socket.terminate();
          alive = false;
          if (socket.readyState === WebSocket.OPEN) socket.ping();
        }, 30000);
        heartbeat.unref();
        socket.on("pong", () => { alive = true; });
        const peer = {
          send(text) {
            if (socket.readyState !== WebSocket.OPEN) return false;
            socket.send(text);
            return true;
          },
          authenticated() {
            authenticated = true;
            clearTimeout(timeout);
          },
          close() { socket.terminate(); },
        };
        socket.on("message", (data, binary) => {
          if (binary || (!authenticated && data.length > 8192) || !onMessage(data.toString("utf8"), peer)) {
            socket.terminate();
          }
        });
        socket.on("error", () => socket.terminate());
        socket.on("close", () => {
          clearTimeout(timeout);
          clearInterval(heartbeat);
          onDisconnect(peer);
        });
      });
    }
    if (!listeners.size) {
      advertisement?.kill();
      advertisement = null;
    } else {
      publish();
    }
  }

  refresh();
  const timer = setInterval(refresh, 10000);
  timer.unref();
  return {
    stop() {
      stopped = true;
      clearInterval(timer);
      for (const address of listeners.keys()) stopListener(address);
      advertisement?.kill();
      advertisement = null;
    },
  };
}

module.exports = { startLANServer, isLocalPeer };
