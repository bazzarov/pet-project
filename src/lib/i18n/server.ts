import { cookies } from "next/headers";
import { getDictionary, normalizeLocale } from "./index";
import { LOCALE_COOKIE_NAME, type Dictionary, type Locale } from "./types";

/**
 * Resolves the active locale from the `lp_lang` cookie on the server, defaulting to Russian (`ru`).
 */
export async function getServerLocale(): Promise<Locale> {
  try {
    const cookieStore = await cookies();
    return normalizeLocale(cookieStore.get(LOCALE_COOKIE_NAME)?.value);
  } catch {
    return "ru";
  }
}

export async function getServerI18n(): Promise<{ locale: Locale; t: Dictionary }> {
  const locale = await getServerLocale();
  return { locale, t: getDictionary(locale) };
}
