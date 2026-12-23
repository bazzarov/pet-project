"use client";

import { Languages } from "lucide-react";
import { useI18n } from "@/components/providers/i18n-provider";
import { Button } from "@/components/ui/button";

export function LanguageSwitcher() {
  const { locale, toggleLocale } = useI18n();

  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      onClick={toggleLocale}
      title={locale === "ru" ? "Switch to English" : "Переключить на русский"}
    >
      <Languages className="h-4 w-4" />
      <span>{locale === "ru" ? "RU → EN" : "EN → RU"}</span>
    </Button>
  );
}
