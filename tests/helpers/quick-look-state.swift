import Foundation

@main
enum QuickLookStateTests {
    static func main() throws {
        let work = URL(fileURLWithPath: CommandLine.arguments[1])
        let resources = work.appendingPathComponent("state-resources")
        try FileManager.default.copyItem(at: work.appendingPathComponent("resources"), to: resources)
        let stateScript = resources.appendingPathComponent("render.js")
        let stateSource = try String(contentsOf: stateScript, encoding: .utf8)
        try (stateSource + "\nvar seen = Object.create(null), renderOriginal = MarkyPreview.renderMarkdown; MarkyPreview = { renderMarkdown: function(source) { if (seen[source]) throw Error('Duplicate parse'); seen[source] = true; return renderOriginal(source); } };\n").write(to: stateScript, atomically: true, encoding: .utf8)
        let file = work.appendingPathComponent("state.md")
        let renderer = MarkdownRenderer(resourcesURL: resources)
        try Data("# first".utf8).write(to: file)
        let originalDate = try file.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate!
        let first = try renderer.render(fileURL: file)
        // Losing the on-disk bundle after initialization must not trigger a reload.
        try FileManager.default.removeItem(at: resources)
        let repeated = try renderer.render(fileURL: file)
        precondition(repeated == first)
        try Data("# later".utf8).write(to: file)
        try FileManager.default.setAttributes([.modificationDate: originalDate], ofItemAtPath: file.path)
        let edited = try renderer.render(fileURL: file)
        precondition(String(decoding: edited, as: UTF8.self).contains("<h1>later</h1>"))
        precondition(edited != first)
        try FileManager.default.removeItem(at: file)
        do {
            _ = try renderer.render(fileURL: file)
            fatalError("A deleted file must not be served from the preview cache")
        } catch {}

        let group = DispatchGroup()
        for index in 0..<12 {
            let url = work.appendingPathComponent("parallel-\(index).md")
            try Data("# document-\(index)".utf8).write(to: url)
            group.enter()
            DispatchQueue.global().async {
                defer { group.leave() }
                do {
                    let output = try renderer.render(fileURL: url)
                    precondition(String(decoding: output, as: UTF8.self).contains("<h1>document-\(index)</h1>"))
                } catch { fatalError("Concurrent preview failed: \(error)") }
            }
        }
        group.wait()

        let failureResources = work.appendingPathComponent("resources")
        let scriptURL = failureResources.appendingPathComponent("render.js")
        let script = try String(contentsOf: scriptURL, encoding: .utf8)
        try (script + "\nvar originalRender = MarkyPreview.renderMarkdown; MarkyPreview = { renderMarkdown: function(source) { if (source === 'fail') throw Error('Expected test error'); return originalRender(source); } };\n").write(to: scriptURL, atomically: true, encoding: .utf8)
        let recovering = MarkdownRenderer(resourcesURL: failureResources)
        try Data("fail".utf8).write(to: file)
        do {
            _ = try recovering.render(fileURL: file)
            fatalError("A failed parse must not be cached")
        } catch MarkdownPreviewError.renderingFailed {}
        try Data("# recovered".utf8).write(to: file)
        let recovered = try recovering.render(fileURL: file)
        precondition(String(decoding: recovered, as: UTF8.self).contains("<h1>recovered</h1>"))
        print("cache, edits, deleted files, concurrent requests and failure recovery passed")
    }
}
