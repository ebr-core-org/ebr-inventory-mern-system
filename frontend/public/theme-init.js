// Set the theme before first paint so dark mode doesn't flash light. Same key and rules as
// src/features/theme/ThemeProvider.tsx. A file, not an inline script in index.html, because the
// Content-Security-Policy only allows scripts from the app's own files (backend/src/config/security.ts).
;(function () {
  var saved = null
  try {
    saved = localStorage.getItem('ebr.theme')
  } catch {
    // Storage blocked (private mode, policy): follow the system setting.
  }
  var dark = saved === 'dark' || (saved !== 'light' && window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches)
  document.documentElement.dataset.theme = dark ? 'dark' : 'light'
})()
