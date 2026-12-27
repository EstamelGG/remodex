// Resolve only the paired Mac's Bonjour service. Its name is a hint, never a trust decision.
import Foundation
import Network

private func logDiscovery(_ message: String) {
    #if DEBUG
    if AppEnvironment.verboseDiagnosticsEnabled { print("[ROUTE] " + message) }
    #endif
}

@MainActor
final class MacLANDiscovery: NSObject, @preconcurrency NetServiceDelegate {
    private var service: NetService?
    private var pending: CheckedContinuation<URL?, Error>?

    func resolve(publicKey: String) async throws -> URL? {
        try Task.checkCancellation()
        guard let key = Data(base64Encoded: publicKey), key.count == 32 else { return nil }
        let name = "Remodex-" + codexSecureFingerprint(for: publicKey)
        let candidate = NetService(domain: "local.", type: "_remodex._tcp.", name: name)
        return try await withTaskCancellationHandler {
            try await withCheckedThrowingContinuation { continuation in
                service = candidate
                pending = continuation
                candidate.delegate = self
                candidate.resolve(withTimeout: 2)
            }
        } onCancel: {
            Task { @MainActor in self.cancel() }
        }
    }

    func cancel() {
        finish(.failure(CancellationError()))
    }

    func netServiceDidResolveAddress(_ sender: NetService) {
        guard sender === service, (1...65535).contains(sender.port) else {
            finish(.success(nil))
            return
        }

        logDiscovery("Resolved Bonjour service")
        for data in sender.addresses ?? [] where data.count >= MemoryLayout<sockaddr_in>.size {
            let address = data.withUnsafeBytes { $0.loadUnaligned(as: sockaddr_in.self) }
            guard address.sin_family == AF_INET else { continue }
            let ip = withUnsafeBytes(of: address.sin_addr) { IPv4Address(Data($0)) }
            if let ip {
                finish(.success(URL(string: "ws://\(ip):\(sender.port)/direct")))
                return
            }
        }
        finish(.success(nil))
    }

    func netService(_ sender: NetService, didNotResolve errorDict: [String: NSNumber]) {
        logDiscovery("Bonjour error \(errorDict[NetService.errorCode]?.intValue ?? 0)")
        finish(.success(nil))
    }

    private func finish(_ result: Result<URL?, Error>) {
        service?.delegate = nil
        service?.stop()
        service = nil
        pending?.resume(with: result)
        pending = nil
    }
}

extension CodexService {
    func discoverLocalMac(publicKey: String) async throws -> String? {
        guard isAppInForeground, !isConnecting else { return nil }
        if let path = networkPathMonitor?.currentPath, path.usesInterfaceType(.cellular),
           !path.usesInterfaceType(.wifi) {
            logDiscovery("Skipping Bonjour on cellular")
            return nil
        }
        if localNetworkAuthorizationStatus == .unknown {
            localNetworkAuthorizationStatus = await LocalNetworkAuthorizationRequester()
                .request(timeoutNanoseconds: 3_000_000_000)
            logDiscovery("Local network authorization \(localNetworkAuthorizationStatus)")
        }
        try Task.checkCancellation()
        logDiscovery("Resolving paired Mac")
        let discovery = MacLANDiscovery()
        lanDiscovery?.cancel()
        lanDiscovery = discovery
        defer {
            if lanDiscovery === discovery { lanDiscovery = nil }
        }
        guard let url = try await discovery.resolve(publicKey: publicKey),
              isDirectLANURL(url) else { return nil }
        logDiscovery("Found private IPv4 endpoint")
        localNetworkAuthorizationStatus = .granted
        return url.absoluteString
    }
}
