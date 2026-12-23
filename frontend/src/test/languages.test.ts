import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { detectLanguage, persistLanguage } from '../i18n/languages'

describe('detectLanguage', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  afterEach(() => {
    localStorage.clear()
  })

  it('returns a stored valid language', () => {
    persistLanguage('ru')
    expect(detectLanguage()).toBe('ru')
  })

  it('falls back to English even when the browser language is not', () => {
    // No stored value; navigator reports Russian. Default must still be 'en'.
    vi.stubGlobal('navigator', { languages: ['ru-RU', 'ru'] })
    expect(detectLanguage()).toBe('en')
    vi.unstubAllGlobals()
  })
})
