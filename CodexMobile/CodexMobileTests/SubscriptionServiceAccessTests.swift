// FILE: SubscriptionServiceAccessTests.swift
// Purpose: Verifies access for both metered and local builds.
// Layer: Unit Test
// Exports: SubscriptionServiceAccessTests
// Depends on: XCTest, CodexMobile

import XCTest
@testable import CodexMobile

@MainActor
final class SubscriptionServiceAccessTests: XCTestCase {
    func testFreshFreeUserStartsWithFiveAttempts() {
        let service = makeService()

        XCTAssertEqual(service.freeSendCount, 0)
        XCTAssertEqual(service.remainingFreeSendAttempts, 5)
        XCTAssertTrue(service.hasFreeSendAccess)
        XCTAssertTrue(service.hasAppAccess)
    }

    func testFreeSendAttemptsStopAtLimit() {
        let service = makeService()

        for _ in 0..<7 {
            service.consumeFreeSendAttemptIfNeeded()
        }

        XCTAssertEqual(service.freeSendCount, 5)
        XCTAssertEqual(service.remainingFreeSendAttempts, 0)
        XCTAssertFalse(service.hasFreeSendAccess)
        XCTAssertFalse(service.hasAppAccess)
    }

    func testLocalAccessDoesNotConsumeAttemptsOrRequirePurchases() async {
        let service = makeService(subscriptionsEnabled: false)
        await service.bootstrap()
        await service.refreshCustomerInfoSilently()
        for _ in 0..<7 {
            service.consumeFreeSendAttemptIfNeeded()
        }

        XCTAssertEqual(service.bootstrapState, .ready)
        XCTAssertEqual(service.freeSendCount, 0)
        XCTAssertFalse(service.hasProAccess)
        XCTAssertTrue(service.hasAppAccess)
    }

    private func makeService(subscriptionsEnabled: Bool = true) -> SubscriptionService {
        let suiteName = "SubscriptionServiceAccessTests.\(UUID().uuidString)"
        let defaults = UserDefaults(suiteName: suiteName) ?? .standard
        defaults.removePersistentDomain(forName: suiteName)
        return SubscriptionService(defaults: defaults, subscriptionsEnabled: subscriptionsEnabled)
    }
}
