import type { Locale as DateFnsLocale } from "date-fns/locale";
import { ar, de, enUS, fr, hi, ja, ko, tr } from "date-fns/locale";

export const locales = [
  "en",
  "fr",
  "de",
  "tr",
  "hi",
  "ko",
  "ja",
  "ar",
] as const;

export type Locale = (typeof locales)[number];

export const defaultLocale: Locale = "en";

export const localeDetails: Record<Locale, { name: string; flag: string }> = {
  en: { name: "English", flag: "🇺🇸" },
  fr: { name: "Français", flag: "🇫🇷" },
  de: { name: "Deutsch", flag: "🇩🇪" },
  tr: { name: "Türkçe", flag: "🇹🇷" },
  hi: { name: "हिंदी", flag: "🇮🇳" },
  ko: { name: "한국어", flag: "🇰🇷" },
  ja: { name: "日本語", flag: "🇯🇵" },
  ar: { name: "العربية", flag: "🇸🇦" },
};

export const dateFnsLocales: Record<Locale, DateFnsLocale> = {
  en: enUS,
  fr,
  de,
  tr,
  hi,
  ko,
  ja,
  ar,
};

/** Languages written right to left; a regional tag like `ar-EG` matches its language. */
const rtlLanguages: readonly string[] = ["ar"];

export function getLocaleDirection(locale: Locale): "ltr" | "rtl" {
  return rtlLanguages.includes(locale.split("-")[0]) ? "rtl" : "ltr";
}
