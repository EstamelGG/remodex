<p align="center">
  <img src="CodexMobile/CodexMobile/Assets.xcassets/remodex-og1.imageset/remodex-og2%20%281%29.png" alt="Remodex" />
</p>

# Remodex

[![npm version](https://img.shields.io/npm/v/remodex)](https://www.npmjs.com/package/remodex)
[![License](https://img.shields.io/badge/License-Apache--2.0-blue.svg)](LICENSE)
[Follow on X](https://x.com/emanueledpt)

Control [Codex](https://openai.com/index/codex/) or [OpenCode](https://opencode.ai/) from your iPhone. Remodex is a local-first open-source bridge + iOS app that keeps the coding runtime on your Mac and lets your phone connect through a paired secure session.

## What's new in this local build

- **Connections** shows how the iPhone reaches each Mac. After QR pairing, Remodex tries **LAN Direct → Self-hosted relay → Shared relay** in that order. A failed route falls back to the next available one. While the app is in the foreground, it checks for a better route every 15 seconds and waits for active work to finish before switching.
- **LAN Direct** discovers the paired Mac over Bonjour after Wi-Fi changes. Allow Local Network access on the iPhone. Both devices need the same private IPv4 subnet, multicast discovery and access to TCP port 19876. Guest Wi-Fi isolation can prevent direct connections.
- **[Self-hosted relay and token](#self-hosted-relay-and-token)** adds an authenticated WSS route. Configure it from the Mac menu bar or iPhone. Both include a copyable token generation command.
- **Local iOS builds** support independent app and widget signing and an optional subscription-free build flag. Bridge version checks run silently. Version information and manual updates remain in Settings.

## Key App Features

- End-to-end encrypted pairing and chats between your iPhone and Mac
- Fast mode for lower-latency turns
- Plan mode for structured planning before execution
- Subagents from iPhone with the `/subagents` command
- Steer active runs without starting over
- Queue follow-up prompts while a turn is still running
- In-app notifications when turns finish or need attention
- Git actions from your phone, including commit, push, pull, and branch switching
- Reasoning controls to tune how much thinking Codex uses
- Access controls with On-Request or Full access
- Photo attachments from camera or library
- One-time QR bootstrap with trusted Mac reconnects
- macOS-only background bridge service via `launchd`
- Live streaming on your phone while Codex runs on your Mac
- Shared thread history with Codex on your Mac
- OpenCode chats with a model chosen at creation, including Zen, Go, and Free models, and shared sessions from your Mac

The repo stays local-first and self-host friendly: the iOS app source does not embed a public hosted endpoint, and the transport layer remains inspectable for anyone who wants to run their own setup.

Today, the background daemon / trusted auto-reconnect flow is implemented for macOS. Self-hosted relay setups still work on other OSes, but they currently use the foreground bridge flow instead of the macOS `launchd` service path.

If you want the public-repo distribution model explained clearly, read [SELF_HOSTING_MODEL.md](SELF_HOSTING_MODEL.md).

> **I am very early in this project. Expect bugs.**
>
> I am not actively accepting contributions yet. If you still want to help, read [CONTRIBUTING.md](CONTRIBUTING.md) first.

## Get the App

The app is live on the [App Store](https://apps.apple.com/us/app/remodex-remote-ai-coding/id6760243963).

Build the iOS app from source in Xcode, install your own signed build on-device, then use the in-app onboarding flow to pair by scanning the QR from `remodex up`.

If you scan the pairing QR with a generic camera or QR reader before installing the app, your device may treat the QR payload as plain text and open a web search instead of pairing.

## Architecture

```
┌──────────────┐       Paired session   ┌───────────────┐       stdin/stdout       ┌─────────────┐
│  Remodex iOS │ ◄────────────────────► │ remodex (Mac) │ ◄──────────────────────► │ codex       │
│  app         │    WebSocket bridge    │ bridge        │    JSON-RPC              │ app-server  │
└──────────────┘                        └───────────────┘                          └─────────────┘
                                               │                                         │
                                               │  Local Codex IPC live state              │ JSONL rollout
                                               ▼                                         ▼
                                        ┌─────────────┐                           ┌─────────────┐
                                        │  Codex.app  │ ◄─── persisted fallback ─│  ~/.codex/  │
                                        │  (desktop)  │      disk on navigate     │  sessions   │
                                        └─────────────┘                           └─────────────┘
```

1. Run `remodex up` on your Mac
2. On macOS, Remodex installs/starts a lightweight background bridge service and prints a QR for first-time pairing or recovery
3. Scan the QR once with the Remodex iOS app to trust that Mac
4. After the first handshake, the iPhone can resolve the Mac's live session through the configured relay and reconnect automatically
5. Your phone sends instructions to Codex through the bridge and receives responses in real-time
6. The bridge handles git operations and local session persistence on your Mac
7. When the local Codex IPC bus is available, Remodex broadcasts live conversation state to Codex Desktop / VSCode; persisted JSONL history and the optional refresh workaround remain as fallbacks

## Repository Structure

This repo contains the local bridge, the iOS app target, and their tests:

```
├── relay/                        # Standalone HTTP and WebSocket relay
├── phodex-bridge/                # Node.js bridge package used by `remodex`
│   ├── bin/                      # CLI entrypoints
│   └── src/                      # Bridge runtime, git/workspace handlers, refresh helpers
├── CodexMobile/                  # Xcode project root
│   ├── CodexMobile/              # App source target
│   │   ├── Services/             # Connection, sync, incoming-event, git, and persistence logic
│   │   ├── Views/                # SwiftUI screens and timeline/sidebar components
│   │   ├── Models/               # RPC, thread, message, and UI models
│   │   └── Assets.xcassets/      # App icons and UI assets
│   ├── RemodexMenuBar/           # macOS menu bar companion
│   ├── CodexMobileTests/         # Unit tests
│   ├── CodexMobileUITests/       # UI tests
│   └── BuildSupport/             # Info.plist, xcconfig defaults, and local override templates
```

## Prerequisites

- **Node.js** v18+
- **[Codex CLI](https://github.com/openai/codex)** installed and in your PATH
- **Codex CLI authenticated on the Mac** (`codex login status` should succeed)
- **[OpenCode CLI](https://opencode.ai/docs/)** installed on the Mac for OpenCode chats; authenticate Zen or Go in OpenCode before selecting those models
- **[Codex desktop app](https://openai.com/index/codex/)** (optional — for viewing threads on your Mac)
- **A signed Remodex iOS build** installed on your iPhone or iPad before scanning the pairing QR
- **macOS** (for desktop refresh features — the core bridge works on any OS)
- **Xcode 16+** (only if building the iOS app from source)

## Codex Authentication

Remodex does not manage OpenAI credentials. It expects the local Codex CLI to be installed and authenticated before the bridge starts:

```sh
codex login status
codex login
```

If startup fails with `Missing environment variable: CODEX_API_KEY`, that error is coming from your Codex CLI configuration, not from Remodex. The safest recovery is to authenticate Codex directly, then restart Remodex:

```sh
codex login
remodex restart
```

If you intentionally use API-key auth, configure Codex itself rather than storing keys in Remodex:

```sh
printenv OPENAI_API_KEY | codex login --with-api-key
remodex restart
```

Do not put live OpenAI API keys into the Remodex launchd plist or relay configuration.

## Install the Bridge

For this checkout's LAN discovery and authenticated relay support, [install the matching Mac bridge](#1-use-the-matching-mac-bridge). The menu bar app can also use a global CLI on the login shell's `PATH` if no local copy is installed.

## Quick Start

For the source build, follow [the Mac setup below](#1-use-the-matching-mac-bridge). If you already have a global CLI with a primary pairing relay configured, start it with

```sh
remodex up
```

On first connect, open the Remodex app, follow the onboarding flow, then scan the QR code from inside the app.

After that first scan:

- the iPhone saves the Mac as a trusted device
- the Mac bridge keeps its identity locally
- the app tries trusted reconnect automatically on later launches
- the QR remains available as a recovery path if trust changes or the relay cannot resolve the live session

For now, the daemon-backed trusted reconnect path is macOS-only. If you self-host on Linux or Windows, pairing still works, but the bridge runs in the foreground unless you set up your own OS-specific service wrapper.

## Run Locally

```sh
./run-local-remodex.sh
```

Run this from the repository root for a temporary pairing session on a trusted local network. The launcher embeds a relay and starts a foreground bridge. It advertises `ws://<your-host>:9000/relay` by default. Use `--hostname <lan-hostname-or-ip>` to select an address reachable from the phone. Keep this temporary pairing relay on the local network.

## Self-hosted relay and token

Pair the iPhone with your Mac once using the normal QR flow. The **Self-hosted relay** field adds a second route for trusted reconnects. Keep the original pairing route in **Shared relay override** or `REMODEX_RELAY`. Those settings drive QR bootstrap and do not send the private relay token.

### 1. Use the matching Mac bridge

Use the iOS app, `RemodexMenuBar` and bridge from the same checkout. If the local bridge is already running and the phone is paired, skip to step 2.

For a fresh install, run these commands from the repository root on the Mac. The menu bar app looks in `~/.remodex/local-bridge` before checking the global CLI.

```sh
bridge="$HOME/.remodex/local-bridge"
mkdir -p "$bridge"
cp -R phodex-bridge/bin phodex-bridge/src phodex-bridge/package*.json "$bridge/"
(cd "$bridge" && npm ci --omit=dev --ignore-scripts)
```

For an existing daemon, run `node "$bridge/bin/remodex.js" restart` to use this copy with the saved pairing configuration. For a new pairing, replace the example URL with a primary relay that both devices can reach without a token, then scan the QR in Remodex.

```sh
REMODEX_RELAY="wss://pairing.example.org/relay" node "$bridge/bin/remodex.js" up
```

If you have no primary relay, use [Run Locally](#run-locally) on your trusted LAN for the first scan. Keep that process running until you have saved and verified the authenticated route. To keep the bridge running in the background afterward, stop the launcher and run the `up` command above with the same LAN pairing URL. The shared fallback only works while its relay is running.

### 2. Create a token on your relay host

Use a machine you control with Node.js 24, npm and Python 3. Only the [relay directory](relay/) is needed on that machine. Run the following command once in a private terminal. Both apps offer the same command under **Generate a relay token**.

```sh
python3 -c 'import secrets; print(secrets.token_hex(32))'
```

Save the 64-character output in a password manager. Each run creates a different token. Use the **same value** for the server and its paired clients.

In Bash, paste that value at the hidden prompt below. This creates a private configuration file outside the repository and refuses to overwrite an existing file.

```bash
(
  set -euC
  umask 077
  mkdir -p "$HOME/.config/remodex-relay"
  read -r -s -p "Relay token: " token
  printf '\n'
  [[ "$token" =~ ^[0-9a-f]{64}$ ]] || { echo "Expected 64 hex characters"; exit 1; }
  printf 'REMODEX_RELAY_TOKEN=%s\n' "$token" > "$HOME/.config/remodex-relay/relay.env"
)
```

### 3. Start the relay

From the repository root on the relay host, install the locked dependencies and start the server. Run it as a regular user. The example keeps port 8941 on loopback for a TLS proxy on the same machine.

```sh
cd relay
npm ci --omit=dev --ignore-scripts
RELAY_BIND_HOST=127.0.0.1 PORT=8941 REMODEX_TRUST_PROXY=true \
  node --env-file="$HOME/.config/remodex-relay/relay.env" server.js
```

This runs in the foreground. For automatic restarts, use the same working directory, Node executable, environment file and three settings in your service manager. Set the file path explicitly for the service account. The standalone server requires a token when listening outside loopback. Always configure a token behind a proxy, even on loopback.

### 4. Connect over WSS

Use a TLS certificate trusted by both devices and valid for the hostname or IP in the URL. The following Nginx location belongs inside an existing HTTPS server block. The trailing slash in `proxy_pass` removes the `/remodex/` prefix for both WebSockets and signed HTTP lookups.

```nginx
location ^~ /remodex/ {
    access_log off;
    error_log /dev/null crit;
    proxy_pass http://127.0.0.1:8941/;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header Authorization $http_authorization;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $remote_addr;
    proxy_read_timeout 120s;
    proxy_buffering off;
    proxy_cache off;
}
```

Validate the configuration with `nginx -t` before reloading Nginx. Keep session paths and authorization headers out of all proxy logs. Only enable `REMODEX_TRUST_PROXY` when the proxy overwrites client IP headers.

Replace `relay.example.org` with your own host. In another terminal on the relay host, check that an anonymous request returns **401** and the authenticated request returns **200**. The second command reads the token from the file without putting it in curl's arguments.

```sh
url=https://relay.example.org/remodex/health
curl -sS -o /dev/null -w '%{http_code}\n' "$url"
sed -n 's/^REMODEX_RELAY_TOKEN=/Authorization: Bearer /p' "$HOME/.config/remodex-relay/relay.env" |
  curl -sS -H @- -o /dev/null -w '%{http_code}\n' "$url"
```

### 5. Save on either device

1. On the Mac, open **Remodex Ctrl → Connections → Self-hosted relay**. On a connected iPhone, open **Connections → Self-hosted relay** for the active Mac.
2. Enter `wss://relay.example.org/remodex/relay` and paste the raw token without `Bearer`. Keep the token out of the URL. Tap **Save** on one device. The paired devices sync over the encrypted connection and store the token in Keychain.
3. **Ready** means the Mac has connected to the relay. The current route appears separately in **Connections**. To verify it, switch the phone to cellular and reconnect. Look for **Self-hosted relay**. Rejoin the same Wi-Fi and leave the app in the foreground while idle to check **LAN Direct**.

For a **401**, check that the proxy forwards `Authorization` and the saved value matches the server. For a **404**, check the prefix on both `/relay/` and `/v1/trusted/session/resolve`. To rotate the token, keep LAN or the original relay available, replace the value in the protected file, restart the relay and save the new value in either app. **Clear token** only clears the paired devices' copy.

## Commands

### `remodex up`

Starts Remodex.

On macOS, `remodex up` is the friendly entrypoint for the background bridge service:

- Writes the daemon config used by the `launchd` service
- Starts or restarts the background bridge service
- Waits for a pairing payload and prints a QR for first-time trust or recovery
- Keeps the bridge alive even if you close the terminal later

On non-macOS platforms, `remodex up` runs the bridge in the foreground.

In both cases the bridge:

- Spawns `codex app-server` (or connects to an existing endpoint)
- Connects the Mac bridge to the configured relay
- Forwards JSON-RPC messages bidirectionally
- Handles git commands from the phone
- Persists the active thread for later resumption

### `remodex start`

macOS only. Starts the background bridge service without waiting for or printing a QR in the current terminal.
If the service is already loaded, this path refreshes it in place.

### `remodex restart`

macOS only. Explicitly restarts the background bridge service without waiting for or printing a QR in the current terminal.
If a service is already installed, restart regenerates its LaunchAgent plist with the current Node/CLI paths and re-bootstraps it, so run it after updating the package. It does not rewrite the saved relay configuration.

### `remodex stop`

macOS only. Stops the background bridge service and clears its transient runtime status.

### `remodex uninstall-service`

macOS only. Unloads the background bridge service from `launchd` and removes its LaunchAgent plist. Saved configuration, logs, and trusted-device data in `~/.remodex` are preserved for a future reinstall.

To remove Remodex completely and safely:

```sh
remodex uninstall-service
npm uninstall -g remodex
```

### `remodex status`

macOS only. Prints the current `launchd` / bridge status, including whether the service is loaded and whether a recent pairing payload exists.

### `remodex run-service`

macOS only. Internal service entrypoint used by `launchd`. You normally do not run this manually.

### `remodex --version`

Prints the installed Remodex CLI version.

```sh
remodex --version
# => 2.0.0
```

### `remodex reset-pairing`

Clears the saved bridge pairing state so the next trusted connection requires a fresh QR bootstrap again.
You normally do not need this for corrupted local state anymore: recent Remodex builds auto-repair unreadable pairing files/mirrors on startup.

```sh
remodex reset-pairing
# => [remodex] Cleared the saved pairing state. Run `remodex up` to pair again.
```

### `remodex resume`

Reopens the last active thread in Codex.app on your Mac.

```sh
remodex resume
# => [remodex] Opened last active thread: abc-123 (phone)
```

### `remodex watch [threadId]`

Tails the event log for a thread in real-time.

```sh
remodex watch
# => [14:32:01] Phone: "Fix the login bug in auth.ts"
# => [14:32:05] Codex: "I'll look at auth.ts and fix the login..."
# => [14:32:18] Task started
# => [14:33:42] Task complete
```

## Environment Variables

Start the local relay and bridge with `./run-local-remodex.sh`, or set `REMODEX_RELAY` to a relay you control. The source checkout does not include a default remote relay.

| Variable | Default | Description |
|----------|---------|-------------|
| `REMODEX_RELAY` | configured by the local launcher, otherwise unset in source checkouts | Session base URL used for QR bootstrap, trusted-session resolve, and phone/Mac session routing |
| `REMODEX_LAN_DIRECT` | enabled on macOS | Set to `false` when starting the bridge to disable Bonjour and direct LAN connections |
| `REMODEX_RELAY_TOKEN` | unset | Server-side bearer token for HTTP and WebSocket requests. Configure the clients in Self-hosted relay |
| `REMODEX_PUSH_SERVICE_URL` | disabled by default | Optional HTTP base URL for managed push registration/completion |
| `REMODEX_CODEX_ENDPOINT` | — | Connect to an existing Codex WebSocket instead of spawning a local `codex app-server` |
| `REMODEX_CODEX_ENDPOINT_INITIALIZE` | `false` | Perform the app-server handshake before connecting to the relay |
| `REMODEX_CODEX_ENDPOINT_METHODS` | — | Comma-separated Remodex RPCs a custom Codex endpoint handles in place of the local bridge |
| `REMODEX_CODEX_APP_PATH` | auto-detected on macOS | Override the local ChatGPT or Codex desktop bundle used for the bundled CLI and handoff |
| `REMODEX_OPENCODE_BIN` | `~/.opencode/bin/opencode` | Path to the local OpenCode executable if installed elsewhere |
| `REMODEX_DESKTOP_IPC_LIVE_SYNC` | `true` | Broadcast Remodex-owned active threads over the local Codex Desktop / VSCode IPC bus |
| `REMODEX_DESKTOP_AUTO_FOLLOW` | `false` | Explicitly opt in to opening phone-driven threads in Codex Desktop |
| `REMODEX_DESKTOP_IPC_SOCKET` | auto-detected | Override the local Codex IPC socket or Windows named pipe path |
| `REMODEX_DESKTOP_IPC_SNAPSHOT_DEBOUNCE_MS` | `75` | Debounce window (ms) for IPC `conversationState` snapshot / patch broadcasts |
| `REMODEX_REFRESH_ENABLED` | `false` | Auto-refresh Codex.app when phone activity is detected (`true` enables it explicitly) |
| `REMODEX_REFRESH_DEBOUNCE_MS` | `1200` | Debounce window (ms) for coalescing refresh events |
| `REMODEX_REFRESH_COMMAND` | — | Custom shell command to run instead of the built-in AppleScript refresh |
| `REMODEX_CODEX_BUNDLE_ID` | `com.openai.codex` | macOS bundle ID of the Codex app |
| `CODEX_HOME` | `~/.codex` | Codex data directory (used here for `sessions/` rollout files) |

```sh
# Enable desktop refresh explicitly
REMODEX_REFRESH_ENABLED=true remodex up

# Disable local Desktop / VSCode IPC live sync
REMODEX_DESKTOP_IPC_LIVE_SYNC=false remodex up

# Optionally open phone-driven threads in Desktop automatically
REMODEX_DESKTOP_AUTO_FOLLOW=true remodex up

# Connect to a stock local Codex app-server WebSocket
REMODEX_CODEX_ENDPOINT=ws://localhost:8080 REMODEX_CODEX_ENDPOINT_INITIALIZE=true remodex up

# Override the primary pairing route for a local test
REMODEX_RELAY="ws://localhost:9000/relay" remodex up

# Enable managed push only if your self-hosted relay also exposes a configured APNs push service
REMODEX_RELAY="wss://relay.example/relay" \
REMODEX_PUSH_SERVICE_URL="https://relay.example" \
remodex up
```

Custom endpoints can opt into exact Remodex RPC names with `REMODEX_CODEX_ENDPOINT_METHODS`.
Supported overrides are `project/quickLocations`, `project/projectlessRoots`,
`project/listDirectory`, `project/searchDirectories`, `project/validatePath`,
`project/createDirectory`, `project/createRootlessChatRoot`,
`thread/contextWindow/read`, `thread/generateTitle`, and `workspace/readImage`.
The endpoint must implement the corresponding Remodex request and response shape.

On the relay/VPS side, keep push disabled until you actually want it. The HTTP push endpoints are off by default and only turn on when you set `REMODEX_ENABLE_PUSH_SERVICE=true`.

## Pairing and Safety

- Remodex is local-first: Codex, git operations, and workspace actions run on your Mac, while the iPhone acts as a paired remote control.
- A relay token controls access to the relay. The paired device identity is still verified on every trusted reconnect, including direct LAN connections.
- The pairing QR carries the connection URL, the session ID, and the bridge identity key used to bootstrap end-to-end encryption. After a successful first scan, the iPhone stores a trusted Mac record in Keychain and the bridge persists its trusted phone identity locally on the Mac.
- On macOS, the bridge can keep running as a lightweight `launchd` service, so the phone can resolve the Mac's current live relay session and reconnect without scanning a new QR every time.
- The QR is still the recovery path when trust changes, the bridge identity rotates, or the relay cannot resolve the current live session.
- The bridge state lives canonically in `~/.remodex/device-state.json` with local-only permissions. On macOS the bridge also mirrors that state to Keychain as best-effort backup/migration data, and recent builds auto-repair unreadable local state on startup instead of requiring manual cleanup.
- The CLI no longer prints the connection URL in plain text below the QR.
- Set `REMODEX_RELAY` only when you want to self-host or test locally against your own setup.
- Leave `REMODEX_TRUST_PROXY` unset for direct/self-hosted installs. Turn it on only when a trusted reverse proxy such as Traefik, Nginx, or Caddy is forwarding the relay traffic.
- The transport implementation is public in [`relay/`](relay/), but your real deployed hostname and credentials should stay private.
- On the iPhone, the default agent permission mode is `On-Request`. Switching the app to `Full access` auto-approves runtime approval prompts from the agent.

## Security and Privacy

Remodex now uses an authenticated end-to-end encrypted channel between the paired iPhone and the bridge running on your Mac. The transport layer still carries the WebSocket traffic, but it does not get the plaintext contents of prompts, tool calls, Codex responses, git output, or workspace RPC payloads once the secure session is established.

The secure channel is built in these steps:

1. The bridge generates and persists a long-term device identity keypair on the Mac.
2. The pairing QR shares the connection URL, session ID, bridge device ID, bridge identity public key, and a short expiry window.
3. During pairing, the iPhone and bridge exchange fresh X25519 ephemeral keys and nonces.
4. The bridge signs the handshake transcript with its Ed25519 identity key, and the iPhone verifies that signature against the public key from the QR code or the previously trusted Mac record.
5. The iPhone signs a client-auth transcript with its own Ed25519 identity key, and the bridge verifies that before accepting the session.
6. Both sides derive directional AES-256-GCM keys with HKDF-SHA256 and then wrap application messages in encrypted envelopes with monotonic counters for replay protection.

Privacy notes:

- The transport layer can still see connection metadata and the plaintext secure control messages used to set up the encrypted session, including session IDs, device IDs, public keys, nonces, and handshake result codes.
- The transport layer does not see decrypted application payloads after the secure handshake succeeds.
- A fresh QR scan can replace the previously trusted iPhone automatically. Use `remodex reset-pairing` only when you intentionally want to wipe the remembered pairing state yourself.
- On-device message history is also encrypted at rest on iPhone using a Keychain-backed AES key.

## SSH Terminal

Remodex can open a native SSH terminal session from your iPhone to a Mac or Windows PC, without going through the bridge. The connection runs directly from the phone over SSH.

Private key material and the optional passphrase are stored in the iOS Keychain with `kSecAttrAccessibleWhenUnlockedThisDeviceOnly`. This means they are protected by iOS Keychain data protection, accessible only while the device is unlocked, never included in iCloud or iTunes backups, and never migrated to another device. If you switch phones you need to re-import the key.

The in-app setup guide walks you through enabling SSH on the target machine (Remote Login on macOS, OpenSSH Server on Windows), creating a dedicated key pair, and entering the connection details. A ready-made Codex prompt is available in the guide so the AI can walk you through the full setup interactively.

## Git Integration

The bridge intercepts `git/*` JSON-RPC calls from the phone and executes them locally:

| Command | Description |
|---------|-------------|
| `git/status` | Branch, tracking info, dirty state, file list, and diff |
| `git/commit` | Commit staged changes with an optional message |
| `git/push` | Push to remote |
| `git/pull` | Pull from remote (auto-aborts on conflict) |
| `git/branches` | List all branches with current/default markers |
| `git/checkout` | Switch branches |
| `git/createBranch` | Create and switch to a new branch |
| `git/log` | Recent commit history |
| `git/stash` | Stash working changes |
| `git/stashPop` | Pop the latest stash |
| `git/resetToRemote` | Hard reset to remote (requires confirmation) |
| `git/remoteUrl` | Get the remote URL and owner/repo |

## Workspace Integration

The bridge also handles local workspace-scoped revert operations for the assistant revert flow:

| Command | Description |
|---------|-------------|
| `workspace/revertPatchPreview` | Checks whether a reverse patch can be applied cleanly in the local repo |
| `workspace/revertPatchApply` | Applies the reverse patch locally when the preview succeeds |

## Codex Desktop App Integration

Remodex works with both the Codex CLI and the Codex desktop app (`Codex.app`). Under the hood, the bridge spawns a `codex app-server` process — the same JSON-RPC interface that powers the desktop app and IDE extensions. Conversations are persisted as JSONL rollout files under `~/.codex/sessions`, so threads started from your phone show up in the desktop app too.

What is live today:

- The iPhone conversation is live while the bridge session is connected.
- The Mac-side Codex runtime is the real runtime doing the work.
- Desktop-owned threads mirror live to the phone: when you open a thread that Codex Desktop is running, the bridge follows Desktop's IPC `conversationState` stream and projects the timeline, approvals, archive state, title, status, and token usage to the phone.
- Remodex-owned active threads are broadcast over the local Codex IPC bus as Desktop / VSCode-compatible `conversationState` updates, and the bridge answers `thread-follower-*` requests (continue, steer, interrupt, approvals, user input) from any IPC client that chooses to follow them.
- On macOS, a newly created phone thread waits for its rollout to materialize, then Remodex opens that exact Codex route once. Codex responds with `thread-stream-following-changed`; Remodex uses that handshake to deliver an immediate full baseline and keep later patches live.

Current boundaries:

- Codex Desktop only accepts an external stream after that thread's route is mounted. Remodex therefore auto-opens a new phone-driven thread while Codex is already running; it does not cold-launch the desktop app. If Codex is closed or auto-follow is disabled, the thread still reaches the shared session catalog and becomes live when you open it.
- Remodex joins the local IPC bus when Codex Desktop or VSCode has created it. If no local IPC router is running, Remodex starts a compatible local router.
- IPC sync keeps a short debounce and falls back to a full snapshot when a patch would be too large or when a client reconnect requires a fresh baseline.
- The IPC protocol is private to Codex clients, so future Codex Desktop / VSCode changes may require bridge updates.

Remodex also keeps the hand-off button in the iPhone app. It explicitly opens the matching thread in `Codex.app` when you want to switch devices or force Desktop to mount a thread.

The older repeated deep-link refresh workaround remains available, but it is off by default. It is separate from the default one-time auto-follow activation.

```sh
# Enable the old deep-link refresh workaround manually
REMODEX_REFRESH_ENABLED=true remodex up
```

This enables debounced remounts of `codex://threads/<id>` during rollout growth and completion. If the local desktop path is unavailable, the bridge self-disables desktop refresh for the rest of that run instead of retrying noisily forever.

## Connection Resilience

- **Auto-reconnect**: If the session connection drops, the bridge reconnects with exponential backoff (1 s → 5 s max)
- **Secure catch-up**: The bridge keeps a bounded local outbound buffer and re-sends missed encrypted messages after a secure reconnect
- **Codex persistence**: The Codex process stays alive across transient session reconnects during the current bridge run
- **Graceful shutdown**: SIGINT/SIGTERM cleanly close all connections

## Building the iOS App

```sh
cd CodexMobile
open CodexMobile.xcodeproj
```

Copy [PrivateOverrides.xcconfig.example](CodexMobile/BuildSupport/PrivateOverrides.xcconfig.example) to `CodexMobile/BuildSupport/PrivateOverrides.xcconfig` once. Set `REMODEX_IOS_TEAM` and `REMODEX_IOS_BUNDLE_ID` for your own signing identity. The widget uses the same team and adds `.RemodexWidget` to the bundle ID. For a local build without subscription checks or message metering, enable both lines in the template's local build section. Keep the override file private.

Build the `CodexMobile` scheme for iPhone and the `RemodexMenuBar` scheme for Mac. The app uses SwiftUI and the current project target is iOS 18.6.

## Contributing

I'm not actively accepting contributions yet. See [CONTRIBUTING.md](CONTRIBUTING.md) for details.

## FAQ

**Do I need an OpenAI API key?**
Not for Remodex itself. You need Codex CLI set up and working independently.

**Does this work on Linux/Windows?**
The core bridge client (Codex forwarding + git) works on any OS. Desktop refresh (AppleScript) is macOS-only, and the built-in daemon / trusted auto-reconnect service path is currently macOS-only too.

**What happens if I close the terminal?**
On macOS, the bridge can keep running in the background through `launchd`, so closing the terminal does not stop the trusted reconnect path. On other OSes, the foreground bridge stops when the terminal stops.

**How do I force a fresh QR pairing?**
Run `remodex reset-pairing`, then start the bridge again with `remodex up`. You should only need this when you intentionally want to replace the paired iPhone or wipe the remembered pairing.

**Can I connect to a remote Codex instance?**
Yes — set `REMODEX_CODEX_ENDPOINT=ws://host:port` to skip spawning a local `codex app-server`.

**Why don't my phone threads show up in the Codex desktop app immediately?**
Phone-created threads appear through the shared local session catalog. Open a thread manually in Codex Desktop to follow its live stream. Remodex does not navigate or activate Desktop by default. `REMODEX_DESKTOP_AUTO_FOLLOW=true` explicitly opts in to automatic navigation.

**Does Remodex support true live sync between phone and `Codex.app`?**
Yes while the relevant client is following the thread. Both directions stream over the local IPC bus. Opening a thread establishes its subscription; phone activity does not need to change the active desktop view. Disk persistence is still the fallback while Codex is closed.

**Can I self-host the relay?**
Yes. Follow [Self-hosted relay and token](#self-hosted-relay-and-token) to add an authenticated route to a paired Mac.

**Can I use Tailscale?**
Yes. Both devices must be able to reach the relay on your private network. A token-protected relay still needs a trusted WSS certificate and goes in **Self-hosted relay** after pairing.

**Is the transport layer safe for sensitive work?**
It is much stronger than a plain text proxy: traffic can be protected in transit with TLS, application payloads are end-to-end encrypted after the secure handshake, and all Codex execution still happens on your Mac. The transport can still observe connection metadata and handshake control messages, so the tightest trust model is to run it yourself.

## License

[Apache License 2.0](LICENSE)

The Remodex name, marks, and branding are not licensed for use in forks or derivative projects. If you fork, redistribute, or publish a modified version, use a different app name and branding.
