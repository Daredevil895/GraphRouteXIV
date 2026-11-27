// Set the theme before first paint to avoid a flash.
// Loaded as an external same-origin script from <head> so CSP `script-src 'self'`
// does not need 'unsafe-inline' (SEC-04).
(function () {
  try {
    var stored = localStorage.getItem('ffxiv-market.theme')
    var theme =
      stored === 'light' || stored === 'dark'
        ? stored
        : window.matchMedia('(prefers-color-scheme: light)').matches
          ? 'light'
          : 'dark'
    document.documentElement.dataset.theme = theme
    document.documentElement.style.colorScheme = theme
    var fontScale = localStorage.getItem('ffxiv-market.fontScale')
    if (
      fontScale === '0.9' ||
      fontScale === '1' ||
      fontScale === '1.1' ||
      fontScale === '1.25'
    ) {
      document.documentElement.style.setProperty('--font-scale', fontScale)
    }
  } catch {
    document.documentElement.dataset.theme = 'dark'
  }
})()
