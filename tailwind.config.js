/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./src/renderer/index.html', './src/renderer/src/**/*.{js,ts,jsx,tsx}'],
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
        'ui-caption': ['0.75rem', '1rem'],
        'ui-body': ['0.875rem', '1.25rem'],
        'ui-title': ['1.5rem', '2rem']
      },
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
