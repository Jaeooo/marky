import type { SVGProps } from 'react'

type IconProps = SVGProps<SVGSVGElement>

export function PlusIcon(props: IconProps): JSX.Element {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true" {...props}>
      <path d="M3 8h10M8 3v10" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  )
}

export function MinusIcon(props: IconProps): JSX.Element {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true" {...props}>
      <path d="M3 8h10" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  )
}

export function CopyIcon(props: IconProps): JSX.Element {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true" {...props}>
      <rect x="5.5" y="5.5" width="8" height="8" rx="1.5" stroke="currentColor" strokeWidth="1.3" />
      <path
        d="M10.5 3H4A1 1 0 0 0 3 4v6.5"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinecap="round"
      />
    </svg>
  )
}

export function WrapIcon(props: IconProps): JSX.Element {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true" {...props}>
      <path
        d="M2.5 3.5h11M2.5 8h8.75a2.25 2.25 0 0 1 0 4.5H8M9.75 10.5l-2 2 2 2M2.5 12.5h2.5"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

export function CheckIcon(props: IconProps): JSX.Element {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true" {...props}>
      <path
        d="m3 8 3 3 7-7"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

export function PinIcon(props: IconProps): JSX.Element {
  return (
    <svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true" {...props}>
      <path
        d="m6 2 6 6M7 3l-3 3-1 3 4 4 3-1 3-3M2 14l3-3"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

export function MatchCaseIcon(props: IconProps): JSX.Element {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true" {...props}>
      <path d="m1.5 12 3.25-8.5L8 12M2.6 9.2h4.3M14 6.8V12" {...stroke} />
      <circle cx="11.8" cy="9.4" r="2.3" {...stroke} />
    </svg>
  )
}

/** Two letters between the ends of a word. */
export function WholeWordIcon(props: IconProps): JSX.Element {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true" {...props}>
      <path d="M7 5v5M9.4 2.8V10M1.75 11v2.25h12.5V11" {...stroke} />
      <circle cx="5" cy="7.9" r="2" {...stroke} />
      <circle cx="11.4" cy="7.9" r="2" {...stroke} />
    </svg>
  )
}

export function SearchIcon(props: IconProps): JSX.Element {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true" {...props}>
      <circle cx="6.5" cy="6.5" r="4.5" stroke="currentColor" strokeWidth="1.3" />
      <path d="m10 10 4 4" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
    </svg>
  )
}

export function SidebarIcon({ active, ...props }: IconProps & { active?: boolean }): JSX.Element {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true" {...props}>
      <rect
        x="1.5"
        y="2.5"
        width="13"
        height="11"
        rx="1.5"
        stroke="currentColor"
        strokeWidth="1.3"
      />
      <rect
        x="1.5"
        y="2.5"
        width="5"
        height="11"
        rx="1.5"
        fill={active ? 'currentColor' : 'none'}
        stroke="currentColor"
        strokeWidth="1.3"
      />
    </svg>
  )
}

export function SettingsIcon(props: IconProps): JSX.Element {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden="true" {...props}>
      <path
        d="m9.5 3-.6 2.2-2 .9-2-.7-2.5 4.3 1.6 1.6v2.3l-1.6 1.6 2.5 4.3 2-.7 2 .9.6 2.3h5l.6-2.3 2-.9 2 .7 2.5-4.3-1.6-1.6v-2.3l1.6-1.6-2.5-4.3-2 .7-2-.9-.6-2.2h-5Z"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <circle cx="12" cy="12" r="3" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  )
}

/** Two pages side by side. */
export function SpreadIcon(props: IconProps): JSX.Element {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true" {...props}>
      <rect x="2" y="3" width="5" height="10" rx="1" stroke="currentColor" strokeWidth="1.5" />
      <rect x="9" y="3" width="5" height="10" rx="1" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  )
}

/** Fit the whole page in the window (arrows pointing up and down in a page). */
export function FitPageIcon(props: IconProps): JSX.Element {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true" {...props}>
      <rect x="4" y="2" width="8" height="12" rx="1" stroke="currentColor" strokeWidth="1.5" />
      <path
        d="m6.5 6 1.5-1.5L9.5 6m-3 4L8 11.5 9.5 10"
        stroke="currentColor"
        strokeWidth="1.25"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

/** Fit the page to the window's width. */
export function FitWidthIcon(props: IconProps): JSX.Element {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true" {...props}>
      <rect x="2" y="4" width="12" height="8" rx="1" stroke="currentColor" strokeWidth="1.5" />
      <path
        d="M6 6.5 4.5 8 6 9.5m4-3L11.5 8 10 9.5"
        stroke="currentColor"
        strokeWidth="1.25"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

/** Pages stacked in one scrolling column. */
export function ContinuousIcon(props: IconProps): JSX.Element {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true" {...props}>
      <rect x="4" y="1.5" width="8" height="5.5" rx="1" stroke="currentColor" strokeWidth="1.5" />
      <rect x="4" y="9" width="8" height="5.5" rx="1" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  )
}

export function ChevronLeftIcon(props: IconProps): JSX.Element {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true" {...props}>
      <path
        d="m10 3-5 5 5 5"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

export function CloseIcon(props: IconProps): JSX.Element {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true" {...props}>
      <path d="M3 3l6 6M9 3l-6 6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  )
}

/** A window with two halves. */
export function SplitIcon(props: IconProps): JSX.Element {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true" {...props}>
      <rect
        x="1.75"
        y="3"
        width="12.5"
        height="10"
        rx="1.5"
        stroke="currentColor"
        strokeWidth="1.4"
      />
      <path d="M8 3v10" stroke="currentColor" strokeWidth="1.4" />
    </svg>
  )
}

/** Pages in a grid. */
export function PagesIcon(props: IconProps): JSX.Element {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true" {...props}>
      {[2, 9].flatMap((x) =>
        [2, 9].map((y) => (
          <rect
            key={`${x} ${y}`}
            x={x}
            y={y}
            width="5"
            height="5"
            rx="1"
            stroke="currentColor"
            strokeWidth="1.4"
          />
        ))
      )}
    </svg>
  )
}

/** A page with its margins marked for cutting. */
export function CropIcon(props: IconProps): JSX.Element {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true" {...props}>
      <path
        d="M4.5 1.5v10h10M1.5 4.5h10v10"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

export function InvertIcon(props: IconProps): JSX.Element {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true" {...props}>
      <circle cx="8" cy="8" r="5.5" stroke="currentColor" strokeWidth="1.5" />
      <path d="M8 2.5a5.5 5.5 0 0 1 0 11z" fill="currentColor" />
    </svg>
  )
}

const stroke = {
  stroke: 'currentColor',
  strokeWidth: 1.4,
  strokeLinecap: 'round',
  strokeLinejoin: 'round'
} as const

export function FolderIcon(props: IconProps): JSX.Element {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true" {...props}>
      <path
        d="M2 4.5A1.5 1.5 0 0 1 3.5 3h2.6l1.4 1.5h5A1.5 1.5 0 0 1 14 6v5.5a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 2 11.5z"
        {...stroke}
      />
    </svg>
  )
}

export function ListIcon(props: IconProps): JSX.Element {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true" {...props}>
      <path d="M6 4h7.5M6 8h7.5M6 12h7.5M2.75 4h.01M2.75 8h.01M2.75 12h.01" {...stroke} />
    </svg>
  )
}

export function OutlineIcon(props: IconProps): JSX.Element {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true" {...props}>
      <path d="M2.5 4h11M5 8h8.5M7.5 12h6" {...stroke} />
    </svg>
  )
}

export function FoldAllIcon(props: IconProps): JSX.Element {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true" {...props}>
      <path d="m4.5 2.5 3.5 3.5 3.5-3.5M4.5 13.5 8 10l3.5 3.5" {...stroke} />
    </svg>
  )
}

export function UnfoldAllIcon(props: IconProps): JSX.Element {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true" {...props}>
      <path d="M4.5 6 8 2.5 11.5 6M4.5 10 8 13.5l3.5-3.5" {...stroke} />
    </svg>
  )
}

/** `filled`: the spot is bookmarked. */
export function HighlightIcon(props: IconProps): JSX.Element {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true" {...props}>
      <path d="m6 8.5 5-6 2.5 2.1-5 6-3 .4zM5.5 11 4 13.5M8 13.5h5.5" {...stroke} />
    </svg>
  )
}

export function CommentIcon(props: IconProps): JSX.Element {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true" {...props}>
      <path
        d="M3.5 2.5h9A1.5 1.5 0 0 1 14 4v6a1.5 1.5 0 0 1-1.5 1.5H8L5 14v-2.5H3.5A1.5 1.5 0 0 1 2 10V4a1.5 1.5 0 0 1 1.5-1.5zM5 5.8h6M5 8.3h3.5"
        {...stroke}
      />
    </svg>
  )
}

export function BookmarkIcon({ filled, ...props }: IconProps & { filled?: boolean }): JSX.Element {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true" {...props}>
      <path
        d="M4.5 2.5h7v11L8 10.8 4.5 13.5z"
        {...stroke}
        fill={filled ? 'currentColor' : 'none'}
      />
    </svg>
  )
}

/** The Ask panel: a speech bubble with a page's folded corner, so asking the document. */
export function AskIcon(props: IconProps): JSX.Element {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true" {...props}>
      <path
        d="M10 2.5H3.5a1.5 1.5 0 0 0-1.5 1.5v6.25a1.5 1.5 0 0 0 1.5 1.5h1V14l2.75-2.25h5.25a1.5 1.5 0 0 0 1.5-1.5V6.25Z"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinejoin="round"
      />
      <path
        d="M10 2.5v2.25a1.5 1.5 0 0 0 1.5 1.5H14"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinejoin="round"
      />
      <path d="M5 6.5h3M5 8.75h4.5" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
    </svg>
  )
}

export function SendIcon(props: IconProps): JSX.Element {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true" {...props}>
      <path
        d="M8 13V3M3.75 7.25 8 3l4.25 4.25"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

/** A dashed frame with a pointer's cross: marking a part of a page. */
/** Go ahead without asking: play, up to a bar. */
export function AllowIcon(props: IconProps): JSX.Element {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true" {...props}>
      <path
        d="M4 3.6v8.8c0 .4.45.65.8.4l6-4.4a.5.5 0 0 0 0-.8l-6-4.4a.5.5 0 0 0-.8.4ZM13 3.25v9.5"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

export function PencilIcon(props: IconProps): JSX.Element {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true" {...props}>
      <path
        d="m9.75 4.25 2 2M3 13l.6-2.6 6.9-6.9a1.4 1.4 0 0 1 2 2l-6.9 6.9L3 13Z"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

export function RegionIcon(props: IconProps): JSX.Element {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true" {...props}>
      <path
        d="M2.75 5.5V4c0-.7.55-1.25 1.25-1.25h1.5M10.5 2.75H12c.7 0 1.25.55 1.25 1.25v1.5M13.25 10.5V12c0 .7-.55 1.25-1.25 1.25h-1.5M5.5 13.25H4c-.7 0-1.25-.55-1.25-1.25v-1.5M8 5.75v4.5M5.75 8h4.5"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

export function StopIcon(props: IconProps): JSX.Element {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 16 16"
      fill="currentColor"
      aria-hidden="true"
      {...props}
    >
      <rect x="4" y="4" width="8" height="8" rx="1.5" />
    </svg>
  )
}

export function NewChatIcon(props: IconProps): JSX.Element {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true" {...props}>
      <path
        d="M8 2.75H4.25a1.5 1.5 0 0 0-1.5 1.5v7.5a1.5 1.5 0 0 0 1.5 1.5h7.5a1.5 1.5 0 0 0 1.5-1.5V8M6.25 9.75l.4-2 5.5-5.5 1.6 1.6-5.5 5.5Z"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

export function BookmarkPlusIcon(props: IconProps): JSX.Element {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true" {...props}>
      <path d="M4.5 13.5v-11h4M4.5 13.5 8 10.8l3.5 2.7V9.5M11 2v4M9 4h4" {...stroke} />
    </svg>
  )
}

export function RefreshIcon(props: IconProps): JSX.Element {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true" {...props}>
      <path d="M13 8a5 5 0 1 1-1.5-3.55M13 2.5v2.4h-2.4" {...stroke} />
    </svg>
  )
}

export function SortIcon(props: IconProps): JSX.Element {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true" {...props}>
      <path d="M5 3v10M2.5 10.5 5 13l2.5-2.5M11 13V3M8.5 5.5 11 3l2.5 2.5" {...stroke} />
    </svg>
  )
}

/** Quick Open: a page with a magnifier, so it reads differently from in-document find. */
export function FileSearchIcon(props: IconProps): JSX.Element {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true" {...props}>
      <path
        d="M9 1.8H4.5a1.2 1.2 0 0 0-1.2 1.2v10a1.2 1.2 0 0 0 1.2 1.2h2M9 1.8l3.7 3.7V7M9 1.8v3a.7.7 0 0 0 .7.7h3"
        {...stroke}
      />
      <circle cx="10.6" cy="11" r="2.4" {...stroke} />
      <path d="m12.4 12.8 1.6 1.6" {...stroke} />
    </svg>
  )
}

export function SunIcon(props: IconProps): JSX.Element {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true" {...props}>
      <circle cx="8" cy="8" r="2.7" {...stroke} />
      <path
        d="M8 1.6v1.5M8 12.9v1.5M1.6 8h1.5M12.9 8h1.5M3.5 3.5l1.1 1.1M11.4 11.4l1.1 1.1M12.5 3.5l-1.1 1.1M4.6 11.4l-1.1 1.1"
        {...stroke}
      />
    </svg>
  )
}

export function MoonIcon(props: IconProps): JSX.Element {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true" {...props}>
      <path d="M13.5 9.6A5.7 5.7 0 0 1 6.4 2.5a5.7 5.7 0 1 0 7.1 7.1z" {...stroke} />
    </svg>
  )
}

/** Window caption glyphs, drawn on a 10px grid with 1px lines like the system's own. */
const caption = { stroke: 'currentColor', strokeWidth: 1, fill: 'none' } as const

export function MinimizeIcon(props: IconProps): JSX.Element {
  return (
    <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true" {...props}>
      <path d="M0 5.5h10" {...caption} />
    </svg>
  )
}

export function MaximizeIcon(props: IconProps): JSX.Element {
  return (
    <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true" {...props}>
      <rect x="0.5" y="0.5" width="9" height="9" {...caption} />
    </svg>
  )
}

export function RestoreIcon(props: IconProps): JSX.Element {
  return (
    <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true" {...props}>
      <path d="M2.5 2.5v-2h7v7h-2M0.5 2.5h7v7h-7z" {...caption} />
    </svg>
  )
}

export function WindowCloseIcon(props: IconProps): JSX.Element {
  return (
    <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true" {...props}>
      <path d="M0 0l10 10M10 0 0 10" {...caption} />
    </svg>
  )
}
