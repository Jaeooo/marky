// Compile with NativeMarkdown.swift; exercises rendered attributes, not just parsing.
import AppKit

@main struct VerifyNativeTrial {
    static func main() throws {
        let fixture = URL(fileURLWithPath: CommandLine.arguments[1])
        let rendered = NativeMarkdown.render(try NativeMarkdown.read(fixture))
        let text = rendered.string as NSString
        func attributes(_ needle: String) -> [NSAttributedString.Key: Any] {
            let range = text.range(of: needle)
            precondition(range.location != NSNotFound, "Missing: \(needle)")
            return rendered.attributes(at: range.location, effectiveRange: nil)
        }
        precondition((attributes("Marky Quick Look")[.font] as! NSFont).pointSize == 32)
        precondition(NSFontManager.shared.traits(of: attributes("마크다운을 읽는 공간")[.font] as! NSFont).contains(.boldFontMask))
        precondition((attributes("inline code")[.font] as! NSFont).isFixedPitch)
        precondition(text.contains("☑ Finder") && text.contains("☐ Marky"))
        precondition(text.contains("function greet(name: string) {\n  return `안녕하세요, ${name}!`\n}"))
        precondition((attributes("function greet")[.paragraphStyle] as! NSParagraphStyle).textBlocks.first?.backgroundColor != nil)
        let header = (attributes("항목")[.paragraphStyle] as! NSParagraphStyle).textBlocks.first as! NSTextTableBlock
        let data = (attributes("가나다라")[.paragraphStyle] as! NSParagraphStyle).textBlocks.first as! NSTextTableBlock
        precondition(header.table === data.table && data.startingRow == 1 && data.startingColumn == 1)
        precondition(text.contains("😀") && text.contains("$E = mc^2$"))

        let untrusted = try AttributedString(markdown: """
        # Safe

        <script>unsafe-block()</script>

        [bad](javascript:alert) [local](file:///etc/passwd) [ok](https://example.com) ![alt](https://example.com/image.png)

        <b>inline content</b>
        """)
        let safe = NativeMarkdown.render(untrusted)
        precondition(!safe.string.contains("unsafe-block") && !safe.string.contains("<b>"))
        precondition(safe.string.contains("inline content") && safe.string.contains("alt"))
        var linkCount = 0
        safe.enumerateAttributes(in: NSRange(location: 0, length: safe.length)) { attrs, _, _ in
            precondition(attrs[.attachment] == nil)
            if let url = attrs[.link] as? URL { precondition(url.scheme == "https"); linkCount += 1 }
        }
        precondition(linkCount == 1)
        let temporary = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: temporary) }
        try Data(repeating: 65, count: 1_048_577).write(to: temporary)
        do { _ = try NativeMarkdown.read(temporary); preconditionFailure("Accepted oversized document") }
        catch NativeTrialError.tooLarge { }
        try "# 한글 😀".data(using: .utf16)!.write(to: temporary)
        let utf16 = try NativeMarkdown.read(temporary)
        precondition(NativeMarkdown.render(utf16).string.contains("한글 😀"))
        try Data([0, 1, 2]).write(to: temporary)
        do { _ = try NativeMarkdown.read(temporary); preconditionFailure("Accepted binary text") }
        catch NativeTrialError.invalidText { }
        print("Native trial: headings, emphasis, code, tasks, table cells, Unicode, inert HTML, safe links and input limits passed.")
    }
}
