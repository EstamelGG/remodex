// FILE: ComposerSubagentAccessory.swift
// Purpose: Opens child conversations from the composer's lower-left controls.

import SwiftUI

extension EnvironmentValues {
    @Entry var subagentAccessory: ComposerSubagentContext? = nil
}

struct ComposerSubagentAccessory: ViewModifier {
    let parentID: String
    let onOpen: (String) -> Void
    @Environment(CodexService.self) private var codex

    func body(content: Content) -> some View {
        let children = codex.threads.filter {
            $0.parentThreadId == parentID && $0.id != parentID && $0.syncState != .archivedLocal
        }
        content.environment(
            \.subagentAccessory,
            children.isEmpty ? nil : ComposerSubagentContext(threads: children, onOpen: onOpen)
        )
    }
}

struct ComposerSubagentContext {
    let threads: [CodexThread]
    let onOpen: (String) -> Void
}

struct ComposerSubagentMenu: View {
    let context: ComposerSubagentContext
    @Environment(CodexService.self) private var codex
    @State private var isPresented = false
    @ScaledMetric(relativeTo: .body) private var rowHeight: CGFloat = 46

    var body: some View {
        HapticButton(action: { isPresented = true }) {
            ComposerPillLabel(
                title: "Subagents (\(context.threads.count))",
                iconSystemName: TurnComposerSlashCommand.subagents.symbolName,
                showsTrailingChevron: false
            )
        }
        .buttonStyle(.plain)
        .popover(isPresented: $isPresented, arrowEdge: .bottom) {
            ScrollView {
                VStack(spacing: 0) {
                    ForEach(context.threads) { thread in
                        HapticButton(action: {
                            isPresented = false
                            context.onOpen(thread.id)
                        }) {
                            SubagentLabelParser.styledText(
                                for: codex.resolvedSubagentDisplayLabel(for: thread),
                                roleSuffixColor: .primary
                            )
                            .font(AppFont.body())
                            .lineLimit(1)
                            .truncationMode(.middle)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .frame(height: rowHeight)
                            .padding(.horizontal, 16)
                            .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                    }
                }
            }
            .scrollBounceBehavior(.basedOnSize)
            .frame(width: 280, height: rowHeight * CGFloat(min(context.threads.count, 6)))
            .padding(.vertical, 8)
            .presentationCompactAdaptation(.popover)
        }
        .task(id: context.threads.map(\.id)) {
            await codex.loadSubagentThreadMetadataIfNeeded(threadIds: context.threads.map(\.id))
        }
    }
}
