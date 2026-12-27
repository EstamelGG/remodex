const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { isLocalPeer } = require("../src/lan-direct");
const { normalizePrivateRelay, createPrivateRelay } = require("../src/private-relay");

test("direct connections require a private IPv4 address on the listening subnet", () => {
  assert.equal(isLocalPeer("10.3.4.55", "10.3.4.2", "255.255.255.0"), true);
  assert.equal(isLocalPeer("172.31.0.4", "172.31.1.5", "255.255.254.0"), true);
  assert.equal(isLocalPeer("192.168.0.88", "192.168.1.2", "255.255.255.0"), false);
  assert.equal(isLocalPeer("203.0.113.1", "203.0.113.2", "255.255.255.0"), false);
  assert.equal(isLocalPeer("::1", "10.1.1.2", "255.255.255.0"), false);
});

test("secondary relay requires a credential-free WSS base URL", () => {
  assert.equal(normalizePrivateRelay("  wss://example.org/  "), "wss://example.org/relay");
  assert.equal(normalizePrivateRelay("wss://example.org:8443/test/relay/"), "wss://example.org:8443/test/relay");
  for (const value of ["ws://example.org", "wss://example.org:0", "wss://user@example.org", "wss://example.org/?secret", "wss://example.org/#fragment"]) {
    assert.throws(() => normalizePrivateRelay(value));
  }
});

test("editing the secondary endpoint leaves the shared configuration untouched", (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "remodex-routes-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const relay = createPrivateRelay({ directory, sharedURL: "wss://shared.example/relay" });
  assert.throws(() => relay.save("wss://shared.example"));
  assert.equal(relay.save("wss://self.example"), "wss://self.example/relay");
  assert.deepEqual(fs.readdirSync(directory), ["private-relay.json"]);
  assert.equal(relay.save(""), "");
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(directory, "private-relay.json"))), { url: "" });
});

test("the phone can add and remove a relay without changing keep-awake settings", async (t) => {
  const { handleDesktopRequest } = require("../src/desktop-handler");
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "remodex-settings-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const relay = createPrivateRelay({ directory, sharedURL: "wss://shared.example/relay" });
  const request = (privateRelay) => new Promise((resolve) => {
    handleDesktopRequest(JSON.stringify({
      id: "settings", method: "desktop/preferences/update", params: { privateRelay },
    }), (raw) => resolve(JSON.parse(raw)), {
      platform: "darwin",
      updateBridgePreferences(settings) {
        assert.deepEqual(settings, { privateRelay });
        return { success: true, preferences: { privateRelay: relay.save(settings.privateRelay) } };
      },
    });
  });
  const saved = await request("wss://self.example");
  assert.equal(saved.result.preferences.privateRelay, "wss://self.example/relay");
  const rejected = await request("ws://self.example");
  assert.ok(rejected.error);
  const removed = await request("");
  assert.equal(removed.result.preferences.privateRelay, "");
});

test("credential sync is versioned, endpoint-bound, redacted and removable", (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "remodex-token-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const items = new Map();
  const credentials = {
    read: ({ credentialId }) => items.get(credentialId),
    write: ({ credentialId }, token) => items.set(credentialId, token),
    remove: ({ credentialId }) => items.delete(credentialId),
  };
  const relay = createPrivateRelay({ directory, credentials, sharedURL: "wss://shared.example/relay" });
  const url = "wss://self.example/relay";
  const token = "mock-credential-1";
  const { revision } = relay.sync({ url, token });
  assert.ok(revision);
  assert.equal(relay.sync({}).token, token);
  assert.equal(relay.sync({ revision }).token, undefined);
  assert.equal(relay.sync({ url }).revision, revision);
  assert.equal(fs.readFileSync(path.join(directory, "private-relay.json"), "utf8").includes(token), false);
  assert.equal(JSON.stringify(relay.status()).includes(token), false);
  for (const invalid of ["bad value", "line\r\nother", "x".repeat(257), null]) {
    assert.throws(() => relay.sync({ url, token: invalid }));
  }
  assert.equal(relay.sync({}).token, token);
  assert.throws(() => relay.sync({ url: "wss://shared.example", token }));
  const rotated = relay.sync({ url, token: "replacement", revision });
  assert.notEqual(rotated.revision, revision);
  assert.equal(items.has(revision), false);
  assert.equal(relay.sync({ url: "wss://different.example" }).token, undefined);
  assert.equal(items.size, 0);
  relay.sync({ url, token });
  assert.equal(relay.sync({ url, token: "" }).revision, "");
  assert.equal(items.size, 0);
  relay.sync({ url, token });
  assert.equal(relay.sync({ url: "" }).url, "");
  assert.equal(items.size, 0);
});

test("Keychain errors never cause an anonymous connection", (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "remodex-token-failure-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  fs.writeFileSync(path.join(directory, "private-relay.json"), JSON.stringify({
    url: "wss://self.example/relay", credentialId: "missing",
  }));
  let attempted = false;
  const relay = createPrivateRelay({
    directory, credentials: { read() { throw new Error("locked"); } },
    registrationHeaders() { attempted = true; }, onChange() {},
  });
  t.after(() => relay.stop());
  relay.start();
  assert.equal(relay.status().privateRelayAuthFailed, true);
  assert.equal(attempted, false);
});
