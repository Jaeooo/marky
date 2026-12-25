import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useFocusBar } from '../focus/focus-mode'
import { saveImageCover } from '../covers/draw-cover'
import { ChevronLeftIcon, IconButton } from './ui'

interface Props {
  path: string
  data: Uint8Array
  siblings: string[]
  /** The toolbar zoom; 100% fits the image to the window. */
  zoom: number
}

const MIME: Record<string, string> = {
  svg: 'image/svg+xml',
  jpg: 'image/jpeg',
  ico: 'image/x-icon',
  // These arrive converted.
  heic: 'image/png',
  heif: 'image/png'
}

function mimeType(path: string): string {
  const ext = /\.([^.\\/]+)$/.exec(path)?.[1].toLowerCase() ?? ''
  return MIME[ext] ?? `image/${ext}`
}

/** One image, fitted to the window, with rotate and previous/next through its folder. */
export default function ImageView({ path, data, siblings, zoom }: Props): JSX.Element {
  const { t } = useTranslation()
  const url = useMemo(
    () =>
      URL.createObjectURL(new Blob([data as Uint8Array<ArrayBuffer>], { type: mimeType(path) })),
    [data, path]
  )
  useEffect(() => () => URL.revokeObjectURL(url), [url])
  const boxRef = useRef<HTMLDivElement>(null)
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null)
  const [box, setBox] = useState({ w: 0, h: 0 })
  const [turns, setTurns] = useState(0)
  const index = siblings.indexOf(path)

  useLayoutEffect(() => {
    const el = boxRef.current
    if (!el) return
    const observer = new ResizeObserver(() => setBox({ w: el.clientWidth, h: el.clientHeight }))
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  const go = (step: number): void => {
    const next = siblings[index + step]
    if (next) void window.marky.openPath(next)
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return
      if ((e.target as HTMLElement).closest('input, textarea, select')) return
      if (e.key === 'ArrowLeft') go(-1)
      else if (e.key === 'ArrowRight') go(1)
      else if (e.key.toLowerCase() === 'r') setTurns((n) => n + (e.shiftKey ? 3 : 1))
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const sideways = turns % 2 === 1
  const padding = 48
  let width = 0
  let height = 0
  if (natural && box.w) {
    const [w, h] = sideways ? [natural.h, natural.w] : [natural.w, natural.h]
    // Fit large images to the window; small ones keep their real size.
    const fit = Math.min(1, (box.w - padding) / w, (box.h - padding) / h)
    width = natural.w * fit * zoom
    height = natural.h * fit * zoom
  }
  const [frameW, frameH] = sideways ? [height, width] : [width, height]

  return (
    <div className="flex h-full flex-col">
      <div
        {...useFocusBar(1)}
        className="flex shrink-0 items-center justify-center gap-1.5 border-b border-line py-1 text-ui-caption text-muted"
      >
        <IconButton
          size="sm"
          disabled={index <= 0}
          onClick={() => go(-1)}
          label={t('viewer.previousImage')}
        >
          <ChevronLeftIcon />
        </IconButton>
        <span className="tabular-nums">
          {index + 1} / {siblings.length}
          {natural && ` · ${natural.w} × ${natural.h}`}
        </span>
        <IconButton
          size="sm"
          disabled={index < 0 || index >= siblings.length - 1}
          onClick={() => go(1)}
          label={t('viewer.nextImage')}
        >
          <ChevronLeftIcon className="rotate-180" />
        </IconButton>
        <IconButton size="sm" onClick={() => setTurns((n) => n + 1)} label={t('viewer.rotate')}>
          <svg
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            aria-hidden="true"
            className="h-4 w-4"
          >
            <path
              d="M13 8a5 5 0 1 1-1.5-3.5M13 2.5V5h-2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </IconButton>
      </div>
      <div ref={boxRef} data-pan className="min-h-0 flex-1 select-none overflow-auto">
        <div className="flex min-h-full min-w-fit items-center justify-center p-6">
          <div style={{ width: frameW, height: frameH }} className="relative shrink-0">
            <img
              src={url}
              alt={path}
              draggable={false}
              onLoad={(e) => {
                setNatural({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })
                void saveImageCover(path, e.currentTarget)
              }}
              style={{
                width,
                height,
                transform: `translate(-50%, -50%) rotate(${turns * 90}deg)`,
                imageRendering: zoom > 2 ? 'pixelated' : undefined
              }}
              className="absolute left-1/2 top-1/2 max-w-none"
            />
          </div>
        </div>
      </div>
    </div>
  )
}
