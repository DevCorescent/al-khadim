const twColors = require('tailwindcss/colors');

/**
 * Brand-tuned palettes. Each shade reads a CSS variable (set in globals.css from
 * the logo's teal, gold and sand) and falls back to Tailwind's own value, so the
 * whole app follows the brand without touching thousands of class names.
 */
const SHADES = ['50', '100', '200', '300', '400', '500', '600', '700', '800', '900', '950'];
const rgbOf = hex => {
  const h = hex.replace('#', '');
  return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16)).join(' ');
};
const themed = name => Object.fromEntries(SHADES.map(k => [k, `rgb(var(--tw-${name}-${k}, ${rgbOf(twColors[name][k])}) / <alpha-value>)`]));
const THEMED = ['gray', 'slate', 'indigo', 'blue', 'sky', 'cyan', 'violet', 'purple', 'fuchsia', 'pink', 'amber', 'yellow', 'orange', 'emerald', 'green', 'red', 'rose', 'teal', 'lime', 'zinc', 'stone', 'neutral'];

/** @type {import('tailwindcss').Config} */
module.exports = {
  darkMode: ['class'],
  content: [
    './src/pages/**/*.{js,ts,jsx,tsx,mdx}',
    './src/components/**/*.{js,ts,jsx,tsx,mdx}',
    './src/app/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  theme: {
    extend: {
      colors: {
        ...Object.fromEntries(THEMED.map(n => [n, themed(n)])),
        // Brand navy (#102638). 400 is the main shade; gold lives in amber/hp-gold.
        primary: {
          DEFAULT: '#102638',
          50:  '#F1F4F7',
          100: '#E2E8EE',
          200: '#C5D0DB',
          300: '#5F7891',
          400: '#102638',
          500: '#0D2030',
          600: '#0B1B29',
          700: '#081520',
          800: '#061019',
          900: '#040B11',
        },
        dark: '#081520',
        // Public website theme — values come from CSS variables set from the
        // Website Builder (lib/homepage/config.ts → themeVars).
        hp: {
          primary:        'rgb(var(--hp-primary) / <alpha-value>)',
          'primary-dark': 'rgb(var(--hp-primary-dark) / <alpha-value>)',
          accent:         'rgb(var(--hp-accent) / <alpha-value>)',
          gold:           'rgb(var(--hp-gold) / <alpha-value>)',
          ink:            'rgb(var(--hp-ink) / <alpha-value>)',
          sand:           'rgb(var(--hp-sand) / <alpha-value>)',
          surface:        'rgb(var(--hp-surface) / <alpha-value>)',
          text:           'rgb(var(--hp-text) / <alpha-value>)',
          muted:          'rgb(var(--hp-muted) / <alpha-value>)',
        },
      },
      borderRadius: {
        'hp-btn':  'var(--hp-radius-btn)',
        'hp-card': 'var(--hp-radius-card)',
      },
      fontFamily: {
        sans: ['Plus Jakarta Sans', '-apple-system', 'BlinkMacSystemFont', 'sans-serif'],
        heading: ['Plus Jakarta Sans', '-apple-system', 'BlinkMacSystemFont', 'sans-serif'],
        'hp-heading': ['var(--hp-font-heading)'],
        'hp-body':    ['var(--hp-font-body)'],
        'hp-arabic':  ['var(--hp-font-arabic)'],
      },
    },
  },
  plugins: [
    function ({ addUtilities }) {
      addUtilities({
        '.scrollbar-hide': {
          '-ms-overflow-style': 'none',
          'scrollbar-width': 'none',
          '&::-webkit-scrollbar': { display: 'none' },
        },
      });
    },
  ],
};
