import { useEffect, useLayoutEffect, useRef, type ComponentProps } from 'react'
import type ElectronView from '../renderer/src/components/HtmlView'
import { useHtmlSearch } from '../renderer/src/html/useHtmlSearch'
import { followPage, setZoom } from './frame'

/** Pages, not films and songs, which the browser shows with players of its own. */
const isPage = (url: string): boolean => /\.html?$/i.test(new URL(url).pathname)

/**
 * In the place of components/HtmlView.tsx. Its <webview> is Electron's; here the page is in a
 * frame. `sandbox` keeps its scripts, forms and windows off, and the policy it is served with
 * (src-tauri/src/files.rs) keeps it away from the network.
 */
export default function HtmlView({
  url,
  path,
  zoom,
  suspended,
  onSearchChange,
  menuState
}: ComponentProps<typeof ElectronView>): JSX.Element {
  const ref = useRef<HTMLIFrameElement>(null)
  // The search is written for a <webview>; ./frame-search takes a frame in its place.
  const search = useHtmlSearch(
    ref as unknown as Parameters<typeof useHtmlSearch>[0],
    url,
    suspended
  )
  useLayoutEffect(() => onSearchChange(path, search), [onSearchChange, path, search])
  useLayoutEffect(() => setZoom(zoom), [zoom])

  useEffect(() => {
    const frame = ref.current
    if (!frame) return
    let stop: (() => void) | undefined
    const onLoad = (): void => {
      stop?.()
      stop = followPage(frame, path, isPage(url))
    }
    frame.addEventListener('load', onLoad)
    frame.src = url.replace(/^file:\/\//, `${location.origin}/page/`)
    return () => {
      frame.removeEventListener('load', onLoad)
      stop?.()
    }
  }, [path, url])

  useEffect(
    () =>
      window.marky.onPageContextMenu(async ({ x, y, selectionText, href }) => {
        const box = ref.current?.getBoundingClientRect()
        if (!box) return
        const highlight = await menuState((x - box.x) / zoom, (y - box.y) / zoom, selectionText)
        window.marky.showContextMenu({
          type: 'document',
          selectionText,
          href: href || undefined,
          highlight
        })
      }),
    [menuState, zoom]
  )

  return (
    // Clipped, not hidden: showing a match in the page would scroll a box that merely hides.
    <div className="h-full w-full overflow-clip bg-white">
      <iframe
        key={url}
        ref={ref}
        title={path}
        sandbox="allow-same-origin"
        className="origin-top-left border-0"
        // Zoomed as a browser does: the page is laid out for a window as much smaller.
        style={{ width: `${100 / zoom}%`, height: `${100 / zoom}%`, transform: `scale(${zoom})` }}
      />
    </div>
  )
}
