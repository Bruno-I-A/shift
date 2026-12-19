module.exports = {
  content: ['./*.html', './assets/*.js'],
  theme: {
    extend: {
      colors: {
        navy: { DEFAULT: '#191918', 2: '#252622' },
        accent: { DEFAULT: '#FFFFFF', deep: '#E4E4E2' },
        gold: '#FFFFFF', paper: '#FFFFFF',
        purple: { DEFAULT: '#FFFFFF', deep: '#E4E4E2' }
      },
      fontFamily: {
        sans: ['Geist', 'system-ui', 'sans-serif'],
        mono: ['Geist Mono', 'ui-monospace', 'monospace']
      }
    }
  }
};
