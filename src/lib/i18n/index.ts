import { enDictionary } from "./en";
import { ruDictionary } from "./ru";
import { DEFAULT_LOCALE, type Dictionary, type Locale } from "./types";

export function normalizeLocale(value: string | undefined | null): Locale {
  if (value === "en") return "en";
  if (value === "ru") return "ru";
  return DEFAULT_LOCALE;
}

export function getDictionary(locale: Locale = DEFAULT_LOCALE): Dictionary {
  return locale === "en" ? enDictionary : ruDictionary;
}
