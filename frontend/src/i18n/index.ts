import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import LanguageDetector from "i18next-browser-languagedetector";
import en from "./locales/en.json";
import hi from "./locales/hi.json";
import bn from "./locales/bn.json";
import mr from "./locales/mr.json";
import te from "./locales/te.json";
import ta from "./locales/ta.json";
import kn from "./locales/kn.json";

// Display metadata for the language switcher (native name + English name).
// Keep this list in the same order you want languages to appear in the menu.
export const SUPPORTED_LANGUAGES = [
  { code: "en", nativeName: "English", englishName: "English" },
  { code: "hi", nativeName: "हिंदी", englishName: "Hindi" },
  { code: "bn", nativeName: "বাংলা", englishName: "Bengali" },
  { code: "mr", nativeName: "मराठी", englishName: "Marathi" },
  { code: "te", nativeName: "తెలుగు", englishName: "Telugu" },
  { code: "ta", nativeName: "தமிழ்", englishName: "Tamil" },
  { code: "kn", nativeName: "ಕನ್ನಡ", englishName: "Kannada" },
] as const;

i18n
  .use(LanguageDetector)
  .use(initReactI18next)
  .init({
    resources: {
      en: { translation: en },
      hi: { translation: hi },
      bn: { translation: bn },
      mr: { translation: mr },
      te: { translation: te },
      ta: { translation: ta },
      kn: { translation: kn },
    },
    fallbackLng: "en",
    supportedLngs: ["en", "hi", "bn", "mr", "te", "ta", "kn"],
    interpolation: { escapeValue: false }, // React already escapes
    detection: {
      // Order: explicit choice from LanguageToggle (localStorage) first,
      // then browser setting, then <html lang> — never re-guess on every
      // visit once someone has picked a language.
      order: ["localStorage", "navigator", "htmlTag"],
      caches: ["localStorage"],
      lookupLocalStorage: "technomart_lang",
    },
  });

export default i18n;
