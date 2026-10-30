// Trial only: not included in normal builds. No WebKit or JavaScript runtime.
import AppKit

enum NativeTrialError: LocalizedError {
    case tooLarge, invalidText
    var errorDescription: String? {
        switch self {
        case .tooLarge: return "This document is too large to preview. Open it in Marky."
        case .invalidText: return "This document is not UTF-8 or UTF-16 text."
        }
    }
}

enum NativeMarkdown {
    static func read(_ url: URL) throws -> AttributedString {
        let handle = try FileHandle(forReadingFrom: url)
        defer { try? handle.close() }
        let data = try handle.read(upToCount: 1_048_577) ?? Data()
        guard data.count <= 1_048_576 else { throw NativeTrialError.tooLarge }
        let encoding: String.Encoding = data.starts(with: [0xFF, 0xFE]) || data.starts(with: [0xFE, 0xFF]) ? .utf16 : .utf8
        guard let source = String(data: data, encoding: encoding), !source.contains("\0") else {
            throw NativeTrialError.invalidText
        }
        return try AttributedString(markdown: source, options: .init(interpretedSyntax: .full))
    }

    private struct Segment {
        let text: String
        let inline: InlinePresentationIntent
        let link: URL?
    }
    private struct Block {
        let identity: Int
        let intents: [PresentationIntent.IntentType]
        var segments: [Segment]
    }

    static func render(_ parsed: AttributedString) -> NSAttributedString {
        var blocks: [Block] = []
        for run in parsed.runs {
            let inline = run.inlinePresentationIntent ?? []
            // Treat author HTML as inert, just as the HTML preview does.
            if inline.contains(.inlineHTML) || inline.contains(.blockHTML) { continue }
            let intents = run.presentationIntent?.components ?? []
            let identity = intents.first?.identity ?? -1
            let segment = Segment(text: String(parsed[run.range].characters), inline: inline, link: run.link)
            if blocks.last?.identity == identity {
                blocks[blocks.count - 1].segments.append(segment)
            } else {
                blocks.append(Block(identity: identity, intents: intents, segments: [segment]))
            }
        }
        let output = NSMutableAttributedString(string: "")
        var tables: [Int: NSTextTable] = [:]
        var seenListItems = Set<Int>()
        for block in blocks {
            let style = NSMutableParagraphStyle()
            style.lineSpacing = 7
            style.paragraphSpacing = 16
            var font = NSFont.systemFont(ofSize: 16)
            var foreground = NSColor.labelColor
            var isCode = false
            var isHeaderCell = false
            var tableID: Int?
            var columns: [PresentationIntent.TableColumn] = []
            var row = 0
            var column = 0
            var listItem: (Int, Int)?
            var ordered = false
            var listDepth = 0
            var prefix = ""
            var thematicBreak = false
            for intent in block.intents {
                switch intent.kind {
                case .header(let level):
                    font = .systemFont(ofSize: [32, 24, 20, 18, 16, 16][min(max(level, 1), 6) - 1], weight: .bold)
                    style.paragraphSpacingBefore = output.length == 0 ? 0 : 20
                    style.lineSpacing = 4
                case .codeBlock:
                    isCode = true
                    font = .monospacedSystemFont(ofSize: 14, weight: .regular)
                    style.lineSpacing = 4
                    style.paragraphSpacing = 0
                    let codeTable = NSTextTable()
                    codeTable.numberOfColumns = 1
                    codeTable.setContentWidth(100, type: .percentageValueType)
                    let background = NSTextTableBlock(table: codeTable, startingRow: 0, rowSpan: 1, startingColumn: 0, columnSpan: 1)
                    background.backgroundColor = .quaternaryLabelColor
                    background.setWidth(12, type: .absoluteValueType, for: .padding)
                    style.textBlocks = [background]
                case .blockQuote:
                    foreground = .secondaryLabelColor
                    style.headIndent += 18
                    style.firstLineHeadIndent += 18
                case .orderedList: ordered = true; listDepth += 1
                case .unorderedList: listDepth += 1
                case .listItem(let ordinal):
                    if listItem == nil { listItem = (intent.identity, ordinal) }
                case .table(let values): tableID = intent.identity; columns = values
                case .tableHeaderRow: isHeaderCell = true
                case .tableRow(let index): row = index
                case .tableCell(let index): column = index
                case .thematicBreak: thematicBreak = true
                default: break
                }
            }
            if let (identity, ordinal) = listItem {
                let first = seenListItems.insert(identity).inserted
                prefix = first ? (ordered ? "\(ordinal).\t" : "•\t") : ""
                style.firstLineHeadIndent = CGFloat(max(listDepth - 1, 0)) * 24
                style.headIndent = CGFloat(listDepth) * 24
                style.tabStops = [NSTextTab(textAlignment: .left, location: style.headIndent)]
                style.paragraphSpacing = 6
            }
            if let tableID {
                let table = tables[tableID] ?? NSTextTable()
                table.numberOfColumns = max(columns.count, 1)
                table.collapsesBorders = true
                table.layoutAlgorithm = .fixedLayoutAlgorithm
                table.setContentWidth(100, type: .percentageValueType)
                tables[tableID] = table
                let cell = NSTextTableBlock(table: table, startingRow: row, rowSpan: 1, startingColumn: column, columnSpan: 1)
                cell.setContentWidth(100 / CGFloat(table.numberOfColumns), type: .percentageValueType)
                cell.setWidth(8, type: .absoluteValueType, for: .padding)
                cell.setWidth(0.5, type: .absoluteValueType, for: .border)
                cell.setBorderColor(.separatorColor)
                if isHeaderCell { cell.backgroundColor = .quaternaryLabelColor; font = .systemFont(ofSize: 16, weight: .semibold) }
                style.textBlocks = [cell]
                style.lineSpacing = 4
                style.paragraphSpacing = 0
                if column < columns.count {
                    switch columns[column].alignment {
                    case .center: style.alignment = .center
                    case .right: style.alignment = .right
                    default: break
                    }
                }
            }
            let base: [NSAttributedString.Key: Any] = [.font: font, .foregroundColor: foreground, .paragraphStyle: style]
            let paragraph = NSMutableAttributedString(string: prefix, attributes: base)
            for segment in block.segments {
                var attributes = base
                var inlineFont = font
                if segment.inline.contains(.code) { inlineFont = .monospacedSystemFont(ofSize: 14, weight: .regular); attributes[.backgroundColor] = NSColor.quaternaryLabelColor }
                var traits: NSFontTraitMask = []
                if segment.inline.contains(.stronglyEmphasized) { traits.insert(.boldFontMask) }
                if segment.inline.contains(.emphasized) { traits.insert(.italicFontMask) }
                if !traits.isEmpty { inlineFont = NSFontManager.shared.convert(inlineFont, toHaveTrait: traits) }
                attributes[.font] = inlineFont
                if segment.inline.contains(.strikethrough) { attributes[.strikethroughStyle] = NSUnderlineStyle.single.rawValue }
                if let link = segment.link, ["https", "http", "mailto"].contains(link.scheme?.lowercased() ?? "") {
                    attributes[.link] = link
                }
                paragraph.append(NSAttributedString(string: thematicBreak ? "────────────" : segment.text, attributes: attributes))
            }
            if listItem != nil {
                // Foundation exposes GFM task markers as text, not checkbox attributes.
                let text = paragraph.string as NSString
                for (source, replacement) in [("[x] ", "☑ "), ("[X] ", "☑ "), ("[ ] ", "☐ ")] {
                    let range = NSRange(location: prefix.utf16.count, length: min(source.utf16.count, text.length - prefix.utf16.count))
                    if text.substring(with: range) == source {
                        paragraph.replaceCharacters(in: range, with: replacement)
                        if prefix == "•\t" { paragraph.deleteCharacters(in: NSRange(location: 0, length: prefix.utf16.count)) }
                        break
                    }
                }
            }
            if isCode && paragraph.string.hasSuffix("\n") { paragraph.deleteCharacters(in: NSRange(location: paragraph.length - 1, length: 1)) }
            paragraph.append(NSAttributedString(string: "\n", attributes: base))
            output.append(paragraph)
        }
        return output
    }
}
