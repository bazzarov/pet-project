import {
  Activity,
  Database,
  FileSpreadsheet,
  ShieldCheck,
  Webhook,
} from "lucide-react";
import Link from "next/link";
import { LanguageSwitcher } from "@/components/language-switcher";
import { TryDemoButton } from "@/components/try-demo-button";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { getServerI18n } from "@/lib/i18n/server";

export const dynamic = "force-dynamic";

const CAPABILITY_ICONS = [Webhook, Activity, FileSpreadsheet, ShieldCheck] as const;

export default async function HomePage() {
  const { t } = await getServerI18n();

  return (
    <main className="mx-auto flex min-h-screen max-w-6xl flex-col justify-between px-6 py-12">
      <div className="space-y-12">
        <nav className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-400">
              <Database className="h-4 w-4" />
            </div>
            <span className="text-lg font-semibold tracking-tight">{t.common.brandName}</span>
            <Badge variant="outline">{t.common.mvpBadge}</Badge>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <LanguageSwitcher />
            <Link href="/login">
              <Button variant="secondary" size="sm">
                {t.common.signIn}
              </Button>
            </Link>
          </div>
        </nav>

        <header className="space-y-6">
          <Badge>{t.home.heroBadge}</Badge>
          <h1 className="max-w-3xl text-4xl font-semibold tracking-tight text-zinc-50 sm:text-5xl">
            {t.home.heroTitle}
          </h1>
          <p className="max-w-2xl text-lg text-muted-foreground">
            {t.home.heroDescription}
          </p>
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <TryDemoButton size="lg" />
            <Link href="/login">
              <Button variant="outline" size="lg">
                {t.common.signIn}
              </Button>
            </Link>
          </div>
        </header>

        <section className="grid gap-4 sm:grid-cols-2">
          {t.home.capabilities.map((item, idx) => {
            const Icon = CAPABILITY_ICONS[idx] ?? Webhook;
            return (
              <Card key={item.title} className="bg-zinc-900/50">
                <CardHeader>
                  <Icon className="mb-2 h-5 w-5 text-emerald-400" />
                  <CardTitle>{item.title}</CardTitle>
                  <CardDescription>{item.description}</CardDescription>
                </CardHeader>
              </Card>
            );
          })}
        </section>
      </div>

      <footer className="mt-16 space-y-4">
        <Separator />
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
          <span>{t.home.footerLeft}</span>
          <span>{t.home.footerRight}</span>
        </div>
      </footer>
    </main>
  );
}
