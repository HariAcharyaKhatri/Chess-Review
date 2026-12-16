/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        app: 'var(--app-background)',
        nav: 'var(--nav-background)',
        surface: {
          DEFAULT: 'var(--surface)',
          raised: 'var(--surface-raised)',
          subtle: 'var(--surface-subtle)',
          hover: 'var(--surface-hover)',
          selected: 'var(--surface-selected)',
        },
        ink: {
          DEFAULT: 'var(--text-primary)',
          secondary: 'var(--text-secondary)',
          muted: 'var(--text-muted)',
        },
        edge: {
          DEFAULT: 'var(--border-subtle)',
          strong: 'var(--border-strong)',
        },
        accent: {
          DEFAULT: 'var(--accent)',
          hover: 'var(--accent-hover)',
          fg: 'var(--accent-foreground)',
        },
        chess: {
          dark: '#262522',
          boardDark: '#769656',
          boardLight: '#eeeed2',
          boardDarkBlue: '#4b7399',
          boardLightBlue: '#eae9d2',
          boardDarkBrown: '#b58863',
          boardLightBrown: '#f0d9b5',
          panel: '#302E2B',
          card: '#3A3935',
          border: '#42403B',
          accent: '#81B64C',
          accentHover: '#95C662',
          blunder: '#ef4444',
          mistake: '#f97316',
          inaccuracy: '#eab308',
          good: '#3b82f6',
          excellent: '#06b6d4',
          best: '#10b981',
          brilliant: '#06b6d4',
          great: '#6366f1',
          missed: '#dc2626',
        },
      },
    },
  },
  plugins: [],
};
