import { sql } from "drizzle-orm";
import { ArrowLeft, CheckCircle2, Database, HeartPulse, ShieldAlert } from "lucide-react";
import Link from "next/link";
import { LanguageSwitcher } from "@/components/language-switcher";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getDb } from "@/db";
import { getOptionalPostHogConfig } from "@/lib/env";
import { getServerI18n } from "@/lib/i18n/server";

export const dynamic = "force-dynamic";

export default async function HealthPage() {
  const { t } = await getServerI18n();
  const checkedAt = new Date().toISOString();
  let dbStatus: "connected" | "unconfigured" | "error" = "unconfigured";
  let dbLatencyMs: number | null = null;

  if (process.env.DATABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY) {
    const start = performance.now();
    try {
      const db = getDb();
      await db.execute(sql`SELECT 1`);
      dbStatus = "connected";
      dbLatencyMs = Math.round(performance.now() - start);
    } catch {
      dbStatus = "error";
    }
  }

  const supabaseReady = Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  );
  const posthogReady = Boolean(getOptionalPostHogConfig());
  const sentryReady = Boolean(process.env.NEXT_PUBLIC_SENTRY_DSN);

  const dbStatusLabel =
    dbStatus === "connected"
      ? t.health.statusConnected
      : dbStatus === "unconfigured"
        ? t.health.statusUnconfigured
        : t.health.statusError;

  return (
    <main className="mx-auto min-h-screen max-w-4xl space-y-8 px-6 py-10">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <Link href="/">
            <Button variant="ghost" size="sm" className="-ml-3">
              <ArrowLeft className="h-4 w-4" />
              {t.common.backToHome}
            </Button>
          </Link>
          <div className="flex items-center gap-2.5">
            <HeartPulse className="h-6 w-6 text-emerald-400" />
            <h1 className="text-2xl font-semibold tracking-tight">{t.health.title}</h1>
            <Badge variant={dbStatus === "error" ? "destructive" : "success"}>
              {dbStatus === "error" ? t.health.degraded : t.health.operational}
            </Badge>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <LanguageSwitcher />
          <Link href="/api/health">
            <Button variant="outline" size="sm">
              {t.health.jsonBtn}
            </Button>
          </Link>
          <Link href="/admin/metrics">
            <Button variant="secondary" size="sm">
              {t.common.metricsLink}
            </Button>
          </Link>
        </div>
      </div>

      {dbStatus === "unconfigured" ? (
        <Alert variant="warning">
          <AlertTitle>{t.health.dbUnconfiguredTitle}</AlertTitle>
          <AlertDescription>{t.health.dbUnconfiguredDesc}</AlertDescription>
        </Alert>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2">
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle>{t.health.appCardTitle}</CardTitle>
              <CheckCircle2 className="h-4 w-4 text-emerald-400" />
            </div>
            <CardDescription>{t.health.appCardDesc}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <div className="flex justify-between">
              <span className="text-muted-foreground">{t.health.serviceLabel}</span>
              <span className="font-mono">leadpulse</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">{t.health.checkedAtLabel}</span>
              <span className="font-mono text-xs">{checkedAt}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">{t.health.nodeLabel}</span>
              <span className="font-mono">{process.version}</span>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle>{t.health.pgCardTitle}</CardTitle>
              {dbStatus === "connected" ? (
                <Database className="h-4 w-4 text-emerald-400" />
              ) : (
                <ShieldAlert className="h-4 w-4 text-amber-400" />
              )}
            </div>
            <CardDescription>{t.health.pgCardDesc}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <div className="flex justify-between">
              <span className="text-muted-foreground">{t.health.statusLabel}</span>
              <Badge
                variant={
                  dbStatus === "connected"
                    ? "success"
                    : dbStatus === "unconfigured"
                      ? "warning"
                      : "destructive"
                }
              >
                {dbStatusLabel}
              </Badge>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">{t.health.latencyLabel}</span>
              <span className="font-mono">
                {dbLatencyMs !== null ? `${dbLatencyMs} ms` : "—"}
              </span>
            </div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>{t.health.subsystemsTitle}</CardTitle>
          <CardDescription>{t.health.subsystemsDesc}</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-3">
          <div className="flex items-center justify-between rounded-lg border border-border p-3">
            <span className="text-sm font-medium">{t.health.supabaseAuth}</span>
            <Badge variant={supabaseReady ? "success" : "secondary"}>
              {supabaseReady ? t.health.configured : t.health.notSet}
            </Badge>
          </div>
          <div className="flex items-center justify-between rounded-lg border border-border p-3">
            <span className="text-sm font-medium">{t.health.posthogAnalytics}</span>
            <Badge variant={posthogReady ? "success" : "secondary"}>
              {posthogReady ? t.health.configured : t.health.notSet}
            </Badge>
          </div>
          <div className="flex items-center justify-between rounded-lg border border-border p-3">
            <span className="text-sm font-medium">{t.health.sentryTracking}</span>
            <Badge variant={sentryReady ? "success" : "secondary"}>
              {sentryReady ? t.health.configured : t.health.notSet}
            </Badge>
          </div>
        </CardContent>
      </Card>
    </main>
  );
}
