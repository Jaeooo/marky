import Foundation

@main
enum QuickLookTestRunner {
    static func main() {
        do {
            let arguments = CommandLine.arguments
            let renderer = MarkdownRenderer(resourcesURL: URL(fileURLWithPath: arguments[1]))
            let html = try renderer.render(fileURL: URL(fileURLWithPath: arguments[2]))
            try html.write(to: URL(fileURLWithPath: arguments[3]))
        } catch {
            FileHandle.standardError.write(Data(error.localizedDescription.utf8))
            exit(1)
        }
    }
}
