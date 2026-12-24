import { useEffect, useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { diagramPreview, type OpenMediaPreview } from '../media/media-preview'

let mermaidMod: Promise<typeof import('mermaid').default> | null = null
const loadMermaid = (): Promise<typeof import('mermaid').default> =>
  (mermaidMod ??= import('mermaid').then((m) => m.default))

/**
 * Dark palette that echoes the light theme's lavender (indigo nodes, indigo
 * lines) instead of mermaid's grayscale built-in `dark` theme. Note boxes use
 * an amber tint to match the light theme's yellow.
 */
const DARK_THEME_VARS: Record<string, string> = {
  darkMode: 'true',
  background: '#171717',
  primaryColor: '#312e81',
  primaryBorderColor: '#818cf8',
  primaryTextColor: '#e0e7ff',
  secondaryColor: '#404040',
  tertiaryColor: '#262626',
  lineColor: '#a5b4fc',
  textColor: '#d4d4d4',
  mainBkg: '#312e81',
  nodeBorder: '#818cf8',
  clusterBkg: '#262626',
  clusterBorder: '#525252',
  titleColor: '#e5e5e5',
  edgeLabelBackground: '#262626',
  noteBkgColor: '#422006',
  noteTextColor: '#fde68a',
  noteBorderColor: '#a16207',
  actorBkg: '#312e81',
  actorBorder: '#818cf8',
  actorTextColor: '#e0e7ff',
  actorLineColor: '#a5b4fc',
  signalColor: '#d4d4d4',
  signalTextColor: '#d4d4d4',
  labelBoxBkgColor: '#312e81',
  labelBoxBorderColor: '#818cf8',
  labelTextColor: '#e0e7ff',
  loopTextColor: '#d4d4d4',
  activationBkgColor: '#3730a3',
  activationBorderColor: '#818cf8',
  sequenceNumberColor: '#171717'
}

/** Track the app's dark-mode class so diagrams re-render on theme toggle. */
function useIsDark(): boolean {
  const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'))
  useEffect(() => {
    const obs = new MutationObserver(() =>
      setDark(document.documentElement.classList.contains('dark'))
    )
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
    return () => obs.disconnect()
  }, [])
  return dark
}

export default function Mermaid({
  chart,
  sourceLines,
  onPreview
}: {
  chart: string
  sourceLines?: unknown
  onPreview?: OpenMediaPreview
}): JSX.Element {
  const { t } = useTranslation()
  const containerRef = useRef<HTMLDivElement>(null)
  const dark = useIsDark()
  const id = useId().replace(/[^a-zA-Z0-9]/g, '')
  const [svg, setSvg] = useState('')
  const [error, setError] = useState('')
  const [pending, setPending] = useState(true)

  useEffect(() => {
    let cancelled = false
    setPending(true)
    loadMermaid()
      .then((mermaid) => {
        mermaid.initialize({
          startOnLoad: false,
          securityLevel: 'strict',
          theme: dark ? 'base' : 'default',
          themeVariables: dark ? DARK_THEME_VARS : {}
        })
        return mermaid.render(`m-${id}-${dark ? 'd' : 'l'}`, chart)
      })
      .then(({ svg }) => {
        if (cancelled) return
        setSvg(svg)
        setError('')
        setPending(false)
      })
      .catch((e) => {
        if (cancelled) return
        setSvg('')
        setError(String(e))
        setPending(false)
      })
    return () => {
      cancelled = true
    }
  }, [chart, id, dark])

  if (error) {
    return (
      <pre data-source-lines={sourceLines} className="text-ui-body text-danger">
        {error}
      </pre>
    )
  }
  const ready = Boolean(onPreview && svg && !pending)
  const open = (): void => {
    const container = containerRef.current
    const diagram = container?.querySelector('svg')
    if (!container || !diagram || !ready) return
    const media = diagramPreview(diagram, t('media.diagram'))
    if (media) onPreview?.(media, container)
  }
  return (
    <div
      ref={containerRef}
      data-render-pending={pending}
      data-source-lines={sourceLines}
      className={`my-4 flex justify-center ${ready ? 'media-preview-trigger' : ''} ${pending && !svg ? 'skeleton mx-auto h-48 max-w-xl' : ''}`}
      role={ready ? 'button' : undefined}
      tabIndex={ready ? 0 : undefined}
      aria-label={ready ? t('media.open', { name: t('media.diagram') }) : undefined}
      title={ready ? t('media.open', { name: t('media.diagram') }) : undefined}
      onClick={(event) => {
        if (event.target instanceof Element && event.target.closest('a')) return
        open()
      }}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget) return
        if (ready && (event.key === 'Enter' || event.key === ' ')) {
          event.preventDefault()
          open()
        }
      }}
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  )
}
