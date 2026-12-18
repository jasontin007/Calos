import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import type { Locale } from '@calos/shared';
import zhTW from './zh-TW.json';
import en from './en.json';

export const resources = {
  'zh-TW': { translation: zhTW },
  en: { translation: en },
} as const;

if (!i18n.isInitialized) {
  void i18n.use(initReactI18next).init({
    compatibilityJSON: 'v4',
    resources,
    lng: 'zh-TW',
    fallbackLng: 'en',
    interpolation: {
      escapeValue: false,
    },
  });
}

export async function setAppLocale(locale: Locale): Promise<void> {
  if (i18n.language !== locale) {
    await i18n.changeLanguage(locale);
  }
}

export default i18n;
