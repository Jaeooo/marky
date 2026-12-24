import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import {
  DEFAULT_DOCUMENT_ZOOM_INDEX,
  DOCUMENT_ZOOM_STEPS,
  type ZoomAction
} from '../../../shared/zoom'
import { fitMediaScale, type PreviewMedia } from '../media/media-preview'
import { Button, CloseIcon, IconButton, MinusIcon, PlusIcon } from './ui'
import './MediaPreview.css'

interface Props {
  media: PreviewMedia
  trigger: HTMLElement
  onClose: () => void
}

export default function MediaPreview({ media, trigger, onClose }: Props): JSX.Element {
  const { t } = useTranslation()
  const dialogRef = useRef<HTMLDialogElement>(null)
  const closeRef = useRef<HTMLButtonElement>(null)
  const viewportRef = useRef<HTMLDivElement>(null)
  const pointerStart = useRef<EventTarget | null>(null)
  const [zoomIndex, setZoomIndex] = useState(DEFAULT_DOCUMENT_ZOOM_INDEX)
  const [fit, setFit] = useState(1)
  const scale = fit * DOCUMENT_ZOOM_STEPS[zoomIndex]

  useLayoutEffect(() => {
    const dialog = dialogRef.current!
    dialog.showModal()
    closeRef.current?.focus({ preventScroll: true })
    return () => {
      dialog.close()
      if (trigger.isConnected) trigger.focus({ preventScroll: true })
    }
  }, [trigger])

  useLayoutEffect(() => {
    const viewport = viewportRef.current!
    const updateFit = (): void => {
      // Leave a little space around the media, including when scrollbars appear.
      setFit(fitMediaScale(media, viewport.clientWidth - 32, viewport.clientHeight - 32))
    }
    updateFit()
    const observer = new ResizeObserver(updateFit)
    observer.observe(viewport)
    return () => observer.disconnect()
  }, [media])

  const changeZoom = useCallback((action: ZoomAction) => {
    setZoomIndex((index) =>
      action === 'reset'
        ? DEFAULT_DOCUMENT_ZOOM_INDEX
        : Math.max(0, Math.min(DOCUMENT_ZOOM_STEPS.length - 1, index + (action === 'in' ? 1 : -1)))
    )
  }, [])

  useEffect(() => window.marky.onDocumentZoom(changeZoom), [changeZoom])

  // Keep the viewed center steady when changing the scale.
  const previousSize = useRef({ width: 0, height: 0 })
  useLayoutEffect(() => {
    const viewport = viewportRef.current!
    const width = Math.max(viewport.clientWidth, media.width * scale + 32)
    const height = Math.max(viewport.clientHeight, media.height * scale + 32)
    const previous = previousSize.current
    viewport.scrollLeft = previous.width
      ? ((viewport.scrollLeft + viewport.clientWidth / 2) / previous.width) * width -
        viewport.clientWidth / 2
      : (width - viewport.clientWidth) / 2
    viewport.scrollTop = previous.height
      ? ((viewport.scrollTop + viewport.clientHeight / 2) / previous.height) * height -
        viewport.clientHeight / 2
      : (height - viewport.clientHeight) / 2
    previousSize.current = { width, height }
  }, [scale, media])

  return createPortal(
    <dialog
      ref={dialogRef}
      className="media-preview"
      aria-label={t('media.title', { name: media.label })}
      onCancel={(event) => {
        event.preventDefault()
        onClose()
      }}
      onContextMenu={(event) => event.stopPropagation()}
      onPointerDown={(event) => {
        pointerStart.current = event.target
      }}
      onClick={(event) => {
        if (
          event.target === pointerStart.current &&
          event.target instanceof Element &&
          event.target.matches('.media-preview, .media-preview-viewport, .media-preview-canvas')
        )
          onClose()
      }}
      onKeyDown={(event) => {
        event.stopPropagation()
        if (event.key === 'Escape') {
          event.preventDefault()
          onClose()
        } else if (event.key === '+' || event.key === '=') {
          event.preventDefault()
          changeZoom('in')
        } else if (event.key === '-') {
          event.preventDefault()
          changeZoom('out')
        } else if (event.key === '0') {
          event.preventDefault()
          changeZoom('reset')
        }
      }}
    >
      <div className="media-preview-controls">
        <IconButton
          size="sm"
          label={t('viewer.zoomOut')}
          onClick={() => changeZoom('out')}
          disabled={zoomIndex === 0}
        >
          <MinusIcon />
        </IconButton>
        <Button
          size="none"
          className="h-6 w-14 text-ui-caption tabular-nums"
          aria-label={t('media.fit')}
          title={t('media.fit')}
          onClick={() => changeZoom('reset')}
        >
          {Math.round(scale * 100)}%
        </Button>
        <IconButton
          size="sm"
          label={t('viewer.zoomIn')}
          onClick={() => changeZoom('in')}
          disabled={zoomIndex === DOCUMENT_ZOOM_STEPS.length - 1}
        >
          <PlusIcon />
        </IconButton>
        <IconButton
          ref={closeRef}
          size="sm"
          label={t('media.close')}
          title={`${t('media.close')} (Esc)`}
          onClick={onClose}
        >
          <CloseIcon />
        </IconButton>
      </div>
      <div ref={viewportRef} data-pan className="media-preview-viewport">
        <div
          className="media-preview-canvas"
          style={{
            width: `max(100%, ${media.width * scale + 32}px)`,
            height: `max(100%, ${media.height * scale + 32}px)`
          }}
        >
          <img
            src={media.src}
            alt={media.label}
            draggable={false}
            className={media.diagram ? 'media-preview-diagram' : undefined}
            style={{ width: media.width * scale, height: media.height * scale }}
          />
        </div>
      </div>
    </dialog>,
    document.body
  )
}
