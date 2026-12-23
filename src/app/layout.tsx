import type { Metadata } from "next";
import type { ReactNode } from "react";
import { I18nProvider } from "@/components/providers/i18n-provider";
import { PostHogProvider } from "@/components/providers/posthog-provider";
import { getOptionalPostHogConfig } from "@/lib/env";
import { getServerLocale } from "@/lib/i18n/server";
import "./globals.css";

export const metadata: Metadata = {
  title: "LeadPulse — Сквозная аналитика лидов и Mini-CRM",
  description:
    "Лёгкий multi-tenant трекер лидов, идемпотентный приём вебхуков, CSV-сверка и First/Last-Touch ROMI.",
};

export default async function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  const posthogConfig = getOptionalPostHogConfig();
  const locale = await getServerLocale();

  return (
    <html lang={locale}>
      <body className="min-h-screen antialiased">
        <I18nProvider initialLocale={locale}>
          <PostHogProvider
            posthogKey={posthogConfig?.key}
            posthogHost={posthogConfig?.host}
          >
            {children}
          </PostHogProvider>
        </I18nProvider>
      </body>
    </html>
  );
}
