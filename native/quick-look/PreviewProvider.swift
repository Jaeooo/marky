import Foundation
import QuickLookUI
import UniformTypeIdentifiers

@objc(PreviewProvider)
final class PreviewProvider: QLPreviewProvider, QLPreviewingController {
    func providePreview(for request: QLFilePreviewRequest,
                        completionHandler handler: @escaping (QLPreviewReply?, Error?) -> Void) {
        guard let resources = Bundle(for: Self.self).resourceURL else {
            handler(nil, MarkdownPreviewError.missingResources)
            return
        }
        let reply = QLPreviewReply(dataOfContentType: .html,
                                   contentSize: CGSize(width: 860, height: 680)) { reply in
            reply.stringEncoding = .utf8
            return try MarkdownRenderer(resourcesURL: resources).render(fileURL: request.fileURL)
        }
        handler(reply, nil)
    }
}
