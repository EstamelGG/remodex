// The menu bar and the bridge use the same writer. The JSON file only references
// a Keychain item bound to the exact normalized WSS endpoint.
const { randomUUID, createHash } = require("node:crypto");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { resolveRemodexStateDir, readDaemonConfig } = require("./daemon-state");

const service = "com.remodex.private-relay";
const validToken = (value) => typeof value === "string" && value.length <= 256
  && /^[A-Za-z0-9._~+/-]+=*$/.test(value);

function normalizePrivateRelay(input) {
  if (typeof input !== "string") throw new Error("Missing relay address");
  const text = input.trim();
  if (!text) return "";
  const url = new URL(text);
  if (!/^wss:\/\//i.test(text) || Buffer.byteLength(text) > 1024 || url.port === "0" || url.protocol !== "wss:"
      || url.username || url.password || text.includes("?") || text.includes("#") || /[\s\\]/.test(text)) {
    throw new Error("Use a wss:// relay address without credentials or query parameters.");
  }
  const prefix = url.pathname.replace(/\/+$/, "");
  url.pathname = prefix.endsWith("/relay") ? prefix : prefix + "/relay";
  return url.toString();
}

function account({ url, credentialId }) {
  return createHash("sha256").update(JSON.stringify([url, credentialId])).digest("hex");
}

function security(args, input) {
  const result = spawnSync("/usr/bin/security", args, {
    input, encoding: "utf8", timeout: 5000, stdio: ["pipe", "pipe", "ignore"],
  });
  if (result.status !== 0) throw new Error("Relay Keychain item unavailable.");
  return result.stdout.trim();
}

const keychain = {
  read(settings) {
    const token = security(["find-generic-password", "-s", service, "-a", account(settings), "-w"]);
    if (!validToken(token)) throw new Error("Invalid relay credential.");
    return token;
  },
  write(settings, token) {
    // Never expose credentials through process arguments or the environment.
    const hex = Buffer.from(token).toString("hex");
    security(["-i"], `add-generic-password -s ${service} -a ${account(settings)} -X ${hex}\n`);
    if (this.read(settings) !== token) throw new Error("Could not save relay credential.");
  },
  remove(settings) {
    security(["delete-generic-password", "-s", service, "-a", account(settings)]);
  },
};

function relaySettingsStore({ directory = resolveRemodexStateDir(), sharedURL, credentials = keychain } = {}) {
  const file = path.join(directory, "private-relay.json");
  function checkedURL(value) {
    const next = normalizePrivateRelay(value);
    if (next && sharedURL && next === normalizePrivateRelayIfSecure(sharedURL)) {
      throw new Error("This is already the shared relay.");
    }
    return next;
  }

  function read() {
    try {
      const saved = JSON.parse(fs.readFileSync(file, "utf8"));
      return { url: checkedURL(saved.url), credentialId: saved.credentialId };
    } catch (error) {
      if (error.code === "ENOENT") return { url: "" };
      throw error;
    }
  }

  function save(value, token) {
    const url = checkedURL(value);
    const previous = read();
    if (token !== undefined && token !== "" && !validToken(token)) throw new Error("Invalid relay token.");
    // Omission preserves an existing token only for an unchanged endpoint.
    if (url && token === undefined && previous.url === url && previous.credentialId) return previous;
    const next = url && token ? { url, credentialId: randomUUID() } : { url };
    fs.mkdirSync(directory, { recursive: true });
    const temp = file + "." + randomUUID();
    try {
      if (next.credentialId) credentials.write(next, token);
      fs.writeFileSync(temp, JSON.stringify(next), { mode: 0o600, flag: "wx" });
      fs.renameSync(temp, file);
    } catch (error) {
      fs.rmSync(temp, { force: true });
      if (next.credentialId) discard(next);
      throw error;
    }
    if (previous.credentialId) discard(previous);
    return next;
  }

  function discard(settings) {
    try { credentials.remove(settings); } catch {
      console.warn("[remodex] Could not remove obsolete relay Keychain item.");
    }
  }

  return { file, read, save, token: (settings) => settings.credentialId ? credentials.read(settings) : "" };
}

function normalizePrivateRelayIfSecure(url) {
  return /^wss:/i.test(url) ? normalizePrivateRelay(url) : "";
}

// The macOS app pipes a small JSON request directly into Node, without a shell.
if (require.main === module) {
  try {
    const input = JSON.parse(fs.readFileSync(0, "utf8"));
    relaySettingsStore({ sharedURL: readDaemonConfig()?.relayUrl }).save(input.url, input.token);
  } catch {
    console.error("Could not save relay. Check the WSS address, token and Keychain access.");
    process.exitCode = 1;
  }
}

module.exports = { normalizePrivateRelay, relaySettingsStore };
