import AppKit
import QuickLookUI

@objc(NativePreviewController)
final class NativePreviewController: NSViewController, QLPreviewingController {
    private var previewText: NSTextView!

    override func loadView() {
        let scroll = NSScrollView(frame: NSRect(x: 0, y: 0, width: 860, height: 680))
        scroll.hasVerticalScroller = true
        scroll.autoresizingMask = [.width, .height]
        scroll.backgroundColor = .textBackgroundColor
        let storage = NSTextStorage()
        let layout = NSLayoutManager()
        let container = NSTextContainer(containerSize: NSSize(width: 796, height: CGFloat.greatestFiniteMagnitude))
        storage.addLayoutManager(layout)
        layout.addTextContainer(container)
        container.widthTracksTextView = true
        container.lineFragmentPadding = 0
        let text = NSTextView(frame: scroll.bounds, textContainer: container)
        text.isEditable = false
        text.isSelectable = true
        text.isRichText = true
        text.isVerticallyResizable = true
        text.isHorizontallyResizable = false
        text.autoresizingMask = [.width]
        text.maxSize = NSSize(width: CGFloat.greatestFiniteMagnitude, height: CGFloat.greatestFiniteMagnitude)
        text.textContainerInset = NSSize(width: 32, height: 32)
        text.backgroundColor = .textBackgroundColor
        text.setAccessibilityLabel("Marky native Markdown trial")
        scroll.documentView = text
        previewText = text
        view = scroll
        preferredContentSize = NSSize(width: 860, height: 680)
    }

    func preparePreviewOfFile(at url: URL, completionHandler handler: @escaping (Error?) -> Void) {
        _ = view
        DispatchQueue.global(qos: .userInitiated).async {
            let result = Result { try NativeMarkdown.read(url) }
            DispatchQueue.main.async {
                do {
                    let rendered = NativeMarkdown.render(try result.get())
                    self.previewText.textStorage?.setAttributedString(rendered)
                    self.previewText.layoutManager?.ensureLayout(for: self.previewText.textContainer!)
                    self.previewText.setSelectedRange(NSRange(location: 0, length: 0))
                    self.previewText.scrollRangeToVisible(NSRange(location: 0, length: 0))
                    handler(nil)
                } catch { handler(error) }
            }
        }
    }
}
