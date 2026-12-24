// Colours come from the CSS variables in src/index.css, which mirror the
// palette of the main site (voltcraft.org.ng) in light and dark mode.
const token = (name) => `rgb(var(--vc-${name}) / <alpha-value>)`

/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        ground: token('ground'), // page
        sheet: token('sheet'), // blocks on the page
        raised: token('raised'), // surfaces above blocks
        ink: token('ink'), // main text
        muted: token('muted'), // secondary text
        faint: token('faint'), // hints
        line: { DEFAULT: token('line'), soft: token('line-soft') },
        trace: token('trace'), // stronger lines
        title: token('title'), // the biggest headings
        gold: { DEFAULT: token('gold'), hover: token('gold-hover') }, // brand fill; black where the page itself is gold
        live: { DEFAULT: token('live'), hover: token('live-hover'), ink: token('live-ink') }, // text and icons in that colour; text on top of it
        earth: token('earth'), // success
        warn: token('warn'), // errors
        wash: 'rgb(var(--vc-gold) / 0.16)', // tint behind selected items
      },
      fontFamily: {
        sans: ['"Familjen Grotesk"', 'system-ui', 'sans-serif'],
        display: ['"Big Shoulders Display"', 'Impact', '"Arial Narrow"', 'sans-serif'],
      },
      // Sheets are square. Things you press or type in are round: 28px is half the height of a button.
      borderRadius: { sm: '10px', md: '28px', lg: '20px', xl: '0px', '2xl': '0px' }
    },
  },
  plugins: [],
}
