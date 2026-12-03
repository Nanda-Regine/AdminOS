/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    './app/**/*.{js,jsx,ts,tsx}',
    './components/**/*.{js,jsx,ts,tsx}',
  ],
  presets: [require('nativewind/preset')],
  theme: {
    extend: {
      colors: {
        navy: {
          900: '#0A0F2C',
          800: '#0F172A',
          700: '#1E293B',
        },
        brand: {
          DEFAULT: '#D6362B',
          dark: '#B32B22',
          light: '#FF8A80',
        },
      },
      fontFamily: {
        sans: ['System'],
      },
    },
  },
  plugins: [],
}
