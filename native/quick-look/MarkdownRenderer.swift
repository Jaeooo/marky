import Foundation
import JavaScriptCore

enum MarkdownPreviewError: LocalizedError {
    case tooLarge, invalidText, missingResources, renderingFailed

    var errorDescription: String? {
        switch self {
        case .tooLarge: return "This document is too large to preview. Open it in Marky."
        case .invalidText: return "This document is not UTF-8 or UTF-16 text."
        case .missingResources: return "The Markdown preview resources are missing."
        case .renderingFailed: return "The Markdown preview could not be rendered."
        }
    }
}

/// One renderer per extension process. Read access is checked before any cache lookup.
final class MarkdownRenderer {
    static let maximumBytes = 1_048_576
    let resourcesURL: URL
    private let lock = NSLock()
    private let pages = NSCache<NSData, NSData>()
    private var engine: (context: JSContext, function: JSValue, css: String)?

    init(resourcesURL: URL) {
        self.resourcesURL = resourcesURL
        pages.countLimit = 8
        pages.totalCostLimit = 8 * 1_048_576
    }

    func render(fileURL: URL) throws -> Data {
        let handle = try FileHandle(forReadingFrom: fileURL)
        defer { try? handle.close() }
        let data = try handle.read(upToCount: Self.maximumBytes + 1) ?? Data()
        guard data.count <= Self.maximumBytes else { throw MarkdownPreviewError.tooLarge }
        // Serialize the shared JS virtual machine and its parser. Content keys also
        // catch same-size edits, preserved modification dates and file replacement.
        lock.lock()
        defer { lock.unlock() }
        if let cached = pages.object(forKey: data as NSData) { return cached as Data }
        let source: String?
        if data.starts(with: [0xFF, 0xFE]) || data.starts(with: [0xFE, 0xFF]) {
            source = String(data: data, encoding: .utf16)
        } else {
            source = String(data: data, encoding: .utf8)
        }
        guard let source, !source.contains("\0") else { throw MarkdownPreviewError.invalidText }
        if engine == nil {
            let script = try String(contentsOf: resourcesURL.appendingPathComponent("render.js"), encoding: .utf8)
            let css = try String(contentsOf: resourcesURL.appendingPathComponent("preview.css"), encoding: .utf8)
            guard let context = JSContext() else { throw MarkdownPreviewError.renderingFailed }
            context.evaluateScript(script)
            guard context.exception == nil,
                  let function = context.objectForKeyedSubscript("MarkyPreview")?.objectForKeyedSubscript("renderMarkdown"),
                  !function.isUndefined else { throw MarkdownPreviewError.renderingFailed }
            engine = (context, function, css)
        }
        guard let engine else { throw MarkdownPreviewError.renderingFailed }
        guard let result = engine.function.call(withArguments: [source]),
              engine.context.exception == nil, result.isString,
              let article = result.toString() else {
            self.engine = nil
            throw MarkdownPreviewError.renderingFailed
        }
        // The returned page contains no scripts, external styles, fonts or images.
        let html = """
        <!doctype html><html><head><meta charset="utf-8">
        <meta name="viewport" content="width=device-width,initial-scale=1">
        <meta name="color-scheme" content="light dark">
        <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
        <title>Marky Markdown Preview</title><style>\(engine.css)</style></head><body>\(article)</body></html>
        """
        let output = Data(html.utf8)
        let cost = data.count + output.count
        if cost <= pages.totalCostLimit {
            pages.setObject(output as NSData, forKey: data as NSData, cost: cost)
        }
        return output
    }
}
