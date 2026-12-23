import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./app/**/*.{ts,tsx}', './components/**/*.{ts,tsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      fontFamily: {
        chat: ['"Nunito Variable"', 'system-ui', 'sans-serif'],
      },
      colors: {
        // Chat screen colours. The values live in app/globals.css, one set
        // for light and one for dark.
        paper: 'rgb(var(--paper) / <alpha-value>)',
        side: 'rgb(var(--side) / <alpha-value>)',
        bubble: 'rgb(var(--bubble) / <alpha-value>)',
        raised: 'rgb(var(--raised) / <alpha-value>)',
        ink: 'rgb(var(--ink) / <alpha-value>)',
        muted: 'rgb(var(--muted) / <alpha-value>)',
        line: 'rgb(var(--line) / <alpha-value>)',
        accent: 'rgb(var(--accent) / <alpha-value>)',
        'on-accent': 'rgb(var(--on-accent) / <alpha-value>)',
        brand: {
          DEFAULT: '#6366f1',
          dark: '#4338ca',
        },
      },
    },
  },
  plugins: [],
};

export default config;
