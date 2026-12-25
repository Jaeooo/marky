/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    './src/renderer/index.html',
    './src/renderer/src/**/*.{js,ts,jsx,tsx}',
    './src/tauri/**/*.tsx'
  ],
  darkMode: 'class',
  theme: {
    extend: {
      colors: Object.fromEntries(
        [
          'canvas',
          'panel',
          'chrome',
          'hover',
          'ink',
          'muted',
          'subtle',
          'line',
          'control-line',
          'accent',
          'accent-ink',
          'accent-hover',
          'brand',
          'focus',
          'danger'
        ].map((name) => [name, `rgb(var(--color-${name}) / <alpha-value>)`])
      ),
      fontFamily: { sans: ['var(--font-ui)'] },
      fontSize: {
        // UI type scale, one role each (documents use the prose scale instead).
        // caption 12px: times, page numbers, hints. body 13px: what is scanned and clicked,
        // such as menus, buttons, tabs and lists. chat 14px: what is read, the conversation.
        // title 20px: a screen's heading.
        'ui-caption': ['0.75rem', '1rem'],
        'ui-body': ['0.8125rem', '1.25rem'],
        'ui-chat': ['0.875rem', '1.5rem'],
        'ui-title': ['1.25rem', '1.75rem']
      },
      lineHeight: { 'ui-text': 'var(--ui-line-height-text)' },
      // Every transition-* utility eases on the design system's curve.
      transitionTimingFunction: { DEFAULT: 'var(--ease-ui)' },
      borderRadius: {
        control: 'var(--radius-control)',
        field: 'var(--radius-field)',
        card: 'var(--radius-card)'
      }
    }
  },
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- Tailwind config uses CommonJS.
  plugins: [require('@tailwindcss/typography')]
}
