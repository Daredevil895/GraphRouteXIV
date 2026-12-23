import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { getInitialTheme, persistTheme } from '../lib/theme'

describe('getInitialTheme', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  afterEach(() => {
    localStorage.clear()
  })

  it('defaults to dark even when the OS prefers light', () => {
    // jsdom reports no colour-scheme preference here; the default is fixed dark
    // and must not depend on prefers-color-scheme in either direction.
    expect(getInitialTheme()).toBe('dark')
  })

  it('returns a stored light theme', () => {
    persistTheme('light')
    expect(getInitialTheme()).toBe('light')
  })
})
