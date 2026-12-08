/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        coral: {
          50: '#fff5f2',
          100: '#ffe8e1',
          200: '#ffd5c8',
          300: '#ffb6a3',
          400: '#f88c70',
          500: '#E86C4A',
          600: '#d45332',
          700: '#b13f24',
          800: '#8e3521',
          900: '#753020',
        },
        cream: {
          50: '#FFFFFF',
          100: '#FCFAF7',
          200: '#FAF7F2',
          300: '#F3EFEA',
          400: '#E8E3DC',
        },
        obsidian: {
          950: '#060609',
          900: '#0D0C12',
          850: '#13121B',
          800: '#1B1A24',
          700: '#272633',
          600: '#3A3849',
        },
        calmBlue: {
          400: '#60A5FA',
          500: '#3B82F6',
          600: '#2563EB',
        },
        sage: {
          400: '#34D399',
          500: '#10B981',
          600: '#059669',
        },
      },
      fontFamily: {
        heading: ['"Space Grotesk"', 'system-ui', '-apple-system', 'sans-serif'],
        sans: ['"DM Sans"', 'system-ui', '-apple-system', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'monospace'],
      },
      boxShadow: {
        soft: '0 8px 30px rgba(0, 0, 0, 0.04)',
        elevated: '0 14px 40px rgba(0, 0, 0, 0.08)',
        'glow-coral': '0 0 25px rgba(232, 108, 74, 0.35)',
        'glow-emerald': '0 0 25px rgba(16, 185, 129, 0.35)',
        'glow-blue': '0 0 25px rgba(59, 130, 246, 0.35)',
      },
    },
  },
  plugins: [],
};
