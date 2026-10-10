import { useEffect, useRef, useState, type ComponentPropsWithoutRef } from 'react'
import { useTranslation } from 'react-i18next'
import type { OpenMediaPreview } from '../media/media-preview'

type Props = ComponentPropsWithoutRef<'img'> & { onPreview: OpenMediaPreview }

export default function PreviewImage({ onPreview, className = '', alt = '', ...props }: Props) {
  const { t } = useTranslation()
  const imageRef = useRef<HTMLImageElement>(null)
  const [ready, setReady] = useState(false)
  const label = alt || t('media.image')
  const updateReady = (): void => {
    const image = imageRef.current
    setReady(Boolean(image?.complete && image.naturalWidth > 0))
  }
  useEffect(updateReady, [props.src, props.srcSet])

  const open = (): void => {
    const image = imageRef.current
    if (!image?.naturalWidth) return
    onPreview(
      { src: image.currentSrc, label, width: image.naturalWidth, height: image.naturalHeight },
      image
    )
  }

  return (
    <img
      {...props}
      ref={imageRef}
      alt={alt}
      className={`${className} ${ready ? 'media-preview-trigger' : ''}`}
      role={ready ? 'button' : undefined}
      tabIndex={ready ? 0 : undefined}
      aria-label={ready ? t('media.open', { name: label }) : undefined}
      title={ready ? t('media.open', { name: label }) : props.title}
      onLoad={updateReady}
      onError={updateReady}
      onClick={open}
      onKeyDown={(event) => {
        if (ready && (event.key === 'Enter' || event.key === ' ')) {
          event.preventDefault()
          open()
        }
      }}
    />
  )
}
