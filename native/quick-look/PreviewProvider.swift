import Foundation
import QuickLookUI
import UniformTypeIdentifiers

@objc(PreviewProvider)
final class PreviewProvider: QLPreviewProvider, QLPreviewingController {
    private static let renderer = Bundle(for: PreviewProvider.self).resourceURL.map {
        MarkdownRenderer(resourcesURL: $0)
    }

    func providePreview(for request: QLFilePreviewRequest,
                        completionHandler handler: @escaping (QLPreviewReply?, Error?) -> Void) {
        guard let renderer = Self.renderer else {
            handler(nil, MarkdownPreviewError.missingResources)
            return
        }
        let reply = QLPreviewReply(dataOfContentType: .html,
                                   contentSize: CGSize(width: 860, height: 680)) { reply in
            reply.stringEncoding = .utf8
            return try renderer.render(fileURL: request.fileURL)
        }
        handler(reply, nil)
    }
}
