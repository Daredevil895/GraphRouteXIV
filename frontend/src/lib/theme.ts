export type Theme = 'light' | 'dark'

const STORAGE_KEY = 'ffxiv-market.theme'

/**
 * Temporary class added to <html> while a theme switch cross-fades. The CSS in
 * index.css only transitions cheap paint properties while this class is present;
 * it is removed shortly after the transition ends so nothing animates outside of
 * an actual theme switch (in particular, never on first page load).
 */
const TRANSITION_CLASS = 'theme-transition'

/** Longer than the 200ms CSS transition so the class outlives the animation. */
const TRANSITION_MS = 250

let transitionTimer: ReturnType<typeof setTimeout> | null = null

export function getSystemTheme(): Theme {
  return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'
}

export function getInitialTheme(): Theme {
  try {
    const stored = localStorage.getItem(STORAGE_KEY)
    if (stored === 'light' || stored === 'dark') {
      return stored
    }
  } catch {
    // Ignore storage failures.
  }
  return getSystemTheme()
}

export function applyTheme(theme: Theme): void {
  const root = document.documentElement
  const changed = root.dataset.theme !== theme

  root.dataset.theme = theme
  root.style.colorScheme = theme

  // No change (theme-init.js already set the same theme before paint, or a
  // redundant call): never start a transition, so the initial load stays
  // animation-free and the no-flash behaviour is untouched.
  if (!changed) return

  // Rapid repeated toggles: drop the pending removal so the class survives and
  // the in-flight transition retargets smoothly instead of snapping off.
  if (transitionTimer !== null) {
    clearTimeout(transitionTimer)
    transitionTimer = null
  }

  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    root.classList.remove(TRANSITION_CLASS)
    return
  }

  root.classList.add(TRANSITION_CLASS)
  transitionTimer = setTimeout(() => {
    root.classList.remove(TRANSITION_CLASS)
    transitionTimer = null
  }, TRANSITION_MS)
}

export function persistTheme(theme: Theme): void {
  try {
    localStorage.setItem(STORAGE_KEY, theme)
  } catch {
    // Ignore storage failures.
  }
}
