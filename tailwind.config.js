/** @type {import('tailwindcss').Config} */
module.exports = {
  future: { hoverOnlyWhenSupported: true },
  content: [
    './pages/**/*.{js,ts,jsx,tsx,mdx}',
    './components/**/*.{js,ts,jsx,tsx,mdx}',
    './app/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  theme: {
    extend: {
      colors: {
        'theme-base': 'var(--bg-canvas)',
        'theme-surface': 'var(--bg-surface)',
        'theme-card': 'var(--bg-surface)',
        'theme-elevated': 'var(--bg-subtle)',
        'theme-input': 'var(--bg-input)',
        'theme-tertiary': 'var(--bg-subtle)',
        'glass-border': 'var(--border-hairline)',
        'glass-subtle': 'var(--border-subtle)',
        'brand-accent': 'var(--accent-brand)',
      },
      fontFamily: {
        display: ["'Plus Jakarta Sans'", 'Inter', '-apple-system', 'BlinkMacSystemFont', 'sans-serif'],
        sans: ['Inter', '-apple-system', 'BlinkMacSystemFont', 'system-ui', 'Helvetica Neue', 'sans-serif'],
        mono: ["'IBM Plex Mono'", 'ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
      },
      fontSize: {
        'kpi': ['2.375rem', { lineHeight: '1.12', fontWeight: '500', letterSpacing: '-0.02em' }],
        'h1': ['1.5rem', { lineHeight: '1.25', fontWeight: '600', letterSpacing: '-0.02em' }],
        'h2': ['1.0625rem', { lineHeight: '1.35', fontWeight: '600', letterSpacing: '-0.02em' }],
        'h3': ['0.9375rem', { lineHeight: '1.4', fontWeight: '600', letterSpacing: '-0.015em' }],
        'body': ['0.9375rem', { lineHeight: '1.47' }],
        'caption': ['0.8125rem', { lineHeight: '1.38' }],
        'micro': ['0.75rem', { lineHeight: '1.33' }],
        'display': ['2.5rem', { lineHeight: '1.1', fontWeight: '600', letterSpacing: '-0.02em' }],
      },
    },
  },
  plugins: [],
}
