/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        // Zarss Design System - Surfaces & Backgrounds
        'surface-canvas': '#121316',
        'surface-card-base': '#1c1d22',
        'surface-card-hover': '#25272e',
        'surface-card-high': '#2f313a',
        'border-subtle': 'rgba(255, 255, 255, 0.06)',

        // Zarss Design System - Primary & Data Accents
        'accent-primary-green': '#34d399',
        'accent-neon-mint': '#4ade80',
        'accent-gold-yellow': '#facc15',
        'accent-muted-cyan': '#2dd4bf',
        'accent-soft-coral': '#fb7185',

        // Zarss Design System - Typography & Neutrals
        'text-primary': '#ffffff',
        'text-secondary': '#9ca3af',
        'text-muted': '#6b7280',

        // Semantic aliases for easier use
        bg: '#121316',
        surface: '#1c1d22',
        'surface-hover': '#25272e',
        'surface-high': '#2f313a',
        border: 'rgba(255, 255, 255, 0.06)',
        text: '#ffffff',
        'text-dim': '#9ca3af',
        'text-quiet': '#6b7280',
        accent: '#34d399',
        'accent-muted': '#4ade80',
        warning: '#facc15',
        danger: '#fb7185',
        info: '#2dd4bf',
      },
      spacing: {
        '4': '4px',
        '8': '8px',
        '12': '12px',
        '16': '16px',
        '24': '24px',
        '32': '32px',
        '48': '48px',
      },
      borderRadius: {
        'card': '16px',
        'card-lg': '24px',
        'btn': '9999px',
        'input': '12px',
        'pill': '9999px',
        'progress': '9999px',
      },
      fontSize: {
        'display-1': ['32px', { lineHeight: '1.2', fontWeight: '700', letterSpacing: '-0.02em' }],
        'heading-1': ['24px', { lineHeight: '1.3', fontWeight: '600' }],
        'heading-2': ['18px', { lineHeight: '1.3', fontWeight: '600' }],
        'subheading': ['14px', { lineHeight: '1.5', fontWeight: '500' }],
        'body': ['14px', { lineHeight: '1.5', fontWeight: '400' }],
        'small': ['12px', { lineHeight: '1.5', fontWeight: '400' }],
        'badge': ['11px', { lineHeight: '1.5', fontWeight: '600' }],
      },
      fontFamily: {
        sans: ['Inter', 'Plus Jakarta Sans', 'Outfit', 'ui-sans-serif', 'system-ui', '-apple-system', 'Segoe UI', 'Roboto', 'sans-serif'],
        mono: ['ui-monospace', 'Consolas', 'monospace'],
      },
      fontVariantNumeric: {
        tabular: 'tabular-nums',
      },
      transitionDuration: {
        'fast': '120ms',
      },
      transitionTimingFunction: {
        'ease-out': 'ease-out',
      },
      boxShadow: {
        'card': '0 4px 20px -2px rgba(0, 0, 0, 0.5)',
        'card-hover': '0 8px 30px -4px rgba(0, 0, 0, 0.6)',
        'focus': '0 0 0 2px #34d399',
        'focus-offset': '0 0 0 2px #34d399, 0 0 0 4px #121316',
      },
    },
  },
  plugins: [],
}