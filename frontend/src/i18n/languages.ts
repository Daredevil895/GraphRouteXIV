export const LANGUAGES = [
  { code: 'en', label: 'English' },
  { code: 'ru', label: 'Русский' },
  { code: 'fr', label: 'Français' },
  { code: 'de', label: 'Deutsch' },
] as const

export type Language = (typeof LANGUAGES)[number]['code']

const STORAGE_KEY = 'ffxiv-market.lang'

export function isLanguage(value: string | null | undefined): value is Language {
  return LANGUAGES.some((language) => language.code === value)
}

export function detectLanguage(): Language {
  try {
    const stored = localStorage.getItem(STORAGE_KEY)
    if (isLanguage(stored)) {
      return stored
    }
  } catch {
    // localStorage can be unavailable in private mode.
  }

  for (const candidate of navigator.languages ?? []) {
    const prefix = candidate.split('-')[0]
    if (isLanguage(prefix)) {
      return prefix
    }
  }

  return 'en'
}

export function persistLanguage(language: Language): void {
  try {
    localStorage.setItem(STORAGE_KEY, language)
  } catch {
    // Ignore storage failures.
  }
}
