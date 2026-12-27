import SwiftUI
#if os(macOS)
import AppKit
#else
import UIKit
#endif

struct RelayTokenCommand: View {
    private static let command = "python3 -c 'import secrets; print(secrets.token_hex(32))'"
    @State private var didCopy = false

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text("Generate a relay token")
                .font(.subheadline.weight(.medium))
            Button(action: copyCommand) {
                HStack(spacing: 8) {
                    Text(verbatim: Self.command)
                        .font(.system(.caption, design: .monospaced))
                        .multilineTextAlignment(.leading)
                        .fixedSize(horizontal: false, vertical: true)
                        .frame(maxWidth: .infinity, alignment: .leading)
                    Image(systemName: didCopy ? "checkmark" : "doc.on.doc")
                        .foregroundStyle(didCopy ? Color.green : Color.accentColor)
                        .frame(width: 20)
                }
                .padding(.horizontal, 10)
                .padding(.vertical, 8)
                .frame(minHeight: 44)
                .background(.quaternary, in: RoundedRectangle(cornerRadius: 8))
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel(didCopy ? "Command copied" : "Copy token generation command")
            .accessibilityValue(Text(verbatim: Self.command))
            .help("Copy command")
            .task(id: didCopy) {
                guard didCopy else { return }
                try? await Task.sleep(for: .seconds(1.5))
                if !Task.isCancelled { didCopy = false }
            }
            Text("Run once on the relay server. Set `REMODEX_RELAY_TOKEN` to the output, restart the relay, then paste the same value here.")
                .font(.caption)
                .foregroundStyle(.secondary)
                .fixedSize(horizontal: false, vertical: true)
        }
    }

    private func copyCommand() {
        #if os(macOS)
        let pasteboard = NSPasteboard.general
        pasteboard.clearContents()
        didCopy = pasteboard.setString(Self.command, forType: .string)
        #else
        UIPasteboard.general.string = Self.command
        didCopy = true
        #endif
    }
}
