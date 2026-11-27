import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'

import de from './locales/de'
import en from './locales/en'
import fr from './locales/fr'
import ru from './locales/ru'
import { detectLanguage } from './languages'

void i18n.use(initReactI18next).init({
  resources: {
    en: { translation: en },
    ru: { translation: ru },
    fr: { translation: fr },
    de: { translation: de },
  },
  lng: detectLanguage(),
  fallbackLng: 'en',
  supportedLngs: ['en', 'ru', 'fr', 'de'],
  interpolation: {
    escapeValue: false,
  },
  react: {
    useSuspense: false,
  },
})

function syncDocumentLanguage(language: string): void {
  document.documentElement.lang = language
}

syncDocumentLanguage(i18n.language)
i18n.on('languageChanged', syncDocumentLanguage)

export default i18n
