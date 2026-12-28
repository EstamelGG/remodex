// FILE: TurnMessageAccessoryViews.swift
// Purpose: Shared lightweight controls and labels used by turn message rows.
// Layer: View Component
// Exports: DiffCountsLabel, ApprovalBanner, AssistantTurnEndActionVisibility
// Depends on: SwiftUI

import SwiftUI

/// Compact `+N -M` label in green/red. Caller applies `.font()`.
struct DiffCountsLabel: View {
    let additions: Int
    let deletions: Int

    var body: some View {
        HStack(spacing: 4) {
            Text("+\(additions)")
                .foregroundStyle(Color.green)
            Text("-\(deletions)")
                .foregroundStyle(Color.red)
        }
    }
}

struct ApprovalBanner: View {
    let request: CodexApprovalRequest
    let isLoading: Bool
    let didFail: Bool
    let onApprove: () -> Void
    let onDecline: () -> Void
    let onApproveForSession: (() -> Void)?

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            RemodexIcon.label("Approval request", systemName: "checkmark.shield")
                .font(AppFont.subheadline())

            ViewThatFits(in: .vertical) {
                details.fixedSize(horizontal: false, vertical: true)
                ScrollView { details }
            }
            .frame(maxHeight: 160)
            .textSelection(.enabled)

            if didFail {
                Text("Couldn’t send your response. Try again.")
                    .font(AppFont.callout())
                    .foregroundStyle(.red)
            }

            HStack {
                Button("Approve", action: {
                    HapticFeedback.shared.triggerImpactFeedback()
                    onApprove()
                })
                .buttonStyle(.borderedProminent)

                Button("Deny", role: .destructive, action: {
                    HapticFeedback.shared.triggerImpactFeedback()
                    onDecline()
                })
                .buttonStyle(.bordered)

                if isLoading {
                    ProgressView()
                }
            }

            if let onApproveForSession {
                Button("Always allow this pattern", action: onApproveForSession)
                    .font(AppFont.callout())
            }
        }
        .disabled(isLoading)
        .padding()
        .background(.thinMaterial, in: RoundedRectangle(cornerRadius: 12))
    }

    private var details: some View {
        let reason = request.reason?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        let command = request.command?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        return VStack(alignment: .leading, spacing: 8) {
            if !reason.isEmpty {
                Text(reason)
            } else if command.isEmpty {
                Text("Codex is requesting permission to continue.")
            }
            if !command.isEmpty {
                Text(command)
                    .font(AppFont.mono(.callout))
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(8)
                    .background(.quaternary, in: RoundedRectangle(cornerRadius: 8))
            }
        }
        .font(AppFont.callout())
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

enum AssistantTurnEndActionVisibility {
    // Ties Diff/Revert to the block's own streaming state so interrupted and
    // turn-less recovered rows keep their end-of-turn controls once settled.
    static func shouldShow(accessoryState: AssistantBlockAccessoryState?) -> Bool {
        guard let accessoryState, !accessoryState.showsRunningIndicator else { return false }
        return accessoryState.blockRevertPresentation != nil
            || accessoryState.blockDiffEntries != nil
    }
}
