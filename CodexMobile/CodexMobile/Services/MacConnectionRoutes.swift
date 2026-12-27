import Foundation

enum MacConnectionRoute: String {
    case lan = "LAN Direct"
    case privateRelay = "Self-hosted relay"
    case shared = "Shared relay"
}

extension CodexService {
    private static let routeRetryDelay: TimeInterval = 30

    // A socket can expire while iOS suspends the app even when the Mac is still
    // reachable. Retry a working LAN route once before backing off on repeated drops.
    func recordRouteDisconnect(now: Date = Date()) {
        guard connectionRoute != .shared else { return }
        if connectionRoute == .lan, isConnected, isInitialized {
            let previous = lastLANDisconnect
            lastLANDisconnect = now
            guard let previous, now.timeIntervalSince(previous) < Self.routeRetryDelay else { return }
        }
        lastRouteFailure[connectionRoute] = now
    }

    // Keep the QR route unchanged. All alternatives are scoped to the pinned Mac.
    func route(for address: String) -> MacConnectionRoute {
        if let url = URL(string: address), isDirectLANURL(url) { return .lan }
        if let base = currentTrustedMacRecord?.privateRelayURL,
           address.hasPrefix(base + "/"),
           UUID(uuidString: String(address.dropFirst(base.count + 1))) != nil,
           !shouldForceQRBootstrapOnNextHandshake { return .privateRelay }
        return .shared
    }

    func preferredAlternative(for mac: CodexTrustedMacRecord, above current: MacConnectionRoute = .shared) async throws -> String? {
        guard current != .lan, mac.macDeviceId == normalizedCurrentTrustedMacDeviceId else { return nil }
        if canRetry(.lan), let address = try await discoverLocalMac(publicKey: mac.macIdentityPublicKey) {
            return address
        }
        guard current == .shared, canRetry(.privateRelay), mac.privateRelayURL != nil else { return nil }
        do {
            return try await privateRelayURL(for: mac)
        } catch is CancellationError {
            throw CancellationError()
        } catch {
            lastRouteFailure[.privateRelay] = Date()
            return nil
        }
    }

    private func canRetry(_ route: MacConnectionRoute) -> Bool {
        guard let failed = lastRouteFailure[route] else { return true }
        return Date().timeIntervalSince(failed) >= Self.routeRetryDelay
    }

    var canUpgradeConnection: Bool {
        !isConnecting && isIdleForRouteChange
    }

    var isIdleForRouteChange: Bool {
        isAppInForeground && isConnected && isInitialized && connectionRoute != .lan
            && pendingApprovals.isEmpty && pendingRequests.isEmpty && activeTurnId == nil
            && !hasAnyRunningTurn && !isBootstrappingConnectionSync
    }

    func refreshPrivateRelay() async {
        guard isConnected, isInitialized, privateRelaySyncID == nil,
              let device = normalizedRelayMacDeviceId else { return }
        try? await syncPrivateRelay(for: device)
    }

    func savePrivateRelay(_ address: String, token: String?, for deviceId: String) async throws {
        let address = address.trimmingCharacters(in: .whitespacesAndNewlines)
        guard address.isEmpty || validPrivateRelay(address) else {
            throw CodexServiceError.invalidInput("Enter a WSS relay address without credentials or query parameters.")
        }
        var params: RPCObject = ["url": .string(address)]
        if let token {
            guard token.isEmpty || validRelayToken(token) else {
                throw CodexServiceError.invalidInput("Invalid relay token.")
            }
            params["token"] = .string(token)
        }
        try await syncPrivateRelay(for: deviceId, changes: params)
    }

    private func syncPrivateRelay(for deviceId: String, changes: RPCObject = [:]) async throws {
        guard isConnected, isInitialized, secureSession?.macDeviceId == deviceId,
              deviceId == normalizedRelayMacDeviceId, let current = trustedMacRegistry.records[deviceId] else {
            throw CodexServiceError.disconnected
        }
        let syncID = UUID()
        privateRelaySyncID = syncID
        defer { if privateRelaySyncID == syncID { privateRelaySyncID = nil } }
        var params = changes
        if let revision = current.privateRelayRevision, current.privateRelayToken != nil {
            params["revision"] = .string(revision)
        }
        let response = try await sendRequest(
            method: "desktop/privateRelay/sync", params: .object(params),
            timeoutNanoseconds: changes.isEmpty ? 4_000_000_000 : 15_000_000_000
        )
        guard syncID == privateRelaySyncID, secureSession?.macDeviceId == deviceId,
              var mac = trustedMacRegistry.records[deviceId],
              mac.macIdentityPublicKey == current.macIdentityPublicKey,
              let settings = response.result?.objectValue,
              let address = settings["url"]?.stringValue, address.isEmpty || validPrivateRelay(address),
              let revision = settings["revision"]?.stringValue else {
            throw CodexServiceError.disconnected
        }
        let base = address.isEmpty ? nil : address
        let token: String?
        if revision.isEmpty {
            token = nil
        } else if let received = settings["token"]?.stringValue, validRelayToken(received), base != nil {
            token = received
        } else if mac.privateRelayRevision == revision, mac.privateRelayURL == base,
                  let saved = mac.privateRelayToken {
            token = saved
        } else {
            throw CodexServiceError.invalidResponse("Relay credential sync failed.")
        }

        let version = token == nil ? nil : revision
        if mac.privateRelayURL != base || mac.privateRelayRevision != version || mac.privateRelayToken != token {
            mac.privateRelayURL = base
            mac.privateRelayToken = token
            mac.privateRelayRevision = version
            trustedMacRegistry.records[deviceId] = mac
            lastRouteFailure[.privateRelay] = nil
            privateRelayAuthFailed = false
            SecureStore.writeCodable(trustedMacRegistry, for: CodexSecureKeys.trustedMacRegistry)
        }
        privateRelayReady = settings["ready"]?.boolValue == true
        if settings["authFailed"]?.boolValue == true { privateRelayAuthFailed = true }
        if privateRelayReady && lastRouteFailure[.privateRelay] == nil { privateRelayAuthFailed = false }
    }

    func validRelayToken(_ token: String) -> Bool {
        token.utf8.count <= 256 && token.range(of: #"\A[A-Za-z0-9._~+/-]+=*\z"#, options: .regularExpression) != nil
    }

    func validPrivateRelay(_ address: String) -> Bool {
        guard address.utf8.count <= 1024, !address.contains(where: { $0.isWhitespace || $0 == "\\" }),
              let parts = URLComponents(string: address), parts.scheme?.lowercased() == "wss",
              parts.host?.isEmpty == false, parts.user == nil, parts.password == nil,
              parts.query == nil, parts.fragment == nil else { return false }
        return (1...65535).contains(parts.port ?? 443)
    }
}
