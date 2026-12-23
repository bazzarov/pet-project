import { Activity, ArrowLeft, BarChart3, Database, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { LanguageSwitcher } from "@/components/language-switcher";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { POSTHOG_EVENT_MATRIX } from "@/lib/analytics/events";
import { isFounderAuthorized } from "@/lib/api/auth";
import { getServerI18n } from "@/lib/i18n/server";
import { getPlatformAdminMetrics } from "@/lib/services/admin-metrics";
import { formatMinorCurrency } from "@/lib/utils";

export const dynamic = "force-dynamic";

export default async function AdminMetricsPage() {
  const { t } = await getServerI18n();
  const allowed = await isFounderAuthorized();

  if (!allowed) {
    return (
      <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center gap-4 px-6 py-12">
        <Alert variant="destructive">
          <AlertTitle>Доступ только для фаундера / Founder Access Required</AlertTitle>
          <AlertDescription>
            Войдите под авторизованной учётной записью фаундера для просмотра внутренних метрик платформы. / Sign in with an authorized founder account to view internal platform metrics.
          </AlertDescription>
        </Alert>
        <div className="flex gap-2">
          <Link href="/login">
            <Button size="sm">Sign In</Button>
          </Link>
          <Link href="/">
            <Button variant="outline" size="sm">
              {t.common.backToHome}
            </Button>
          </Link>
        </div>
      </main>
    );
  }

  const metrics = await getPlatformAdminMetrics();
  const totals = metrics.totals;

  return (
    <main className="mx-auto min-h-screen max-w-6xl space-y-8 px-6 py-10">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <Link href="/">
            <Button variant="ghost" size="sm" className="-ml-3">
              <ArrowLeft className="h-4 w-4" />
              {t.common.backToHome}
            </Button>
          </Link>
          <div className="flex items-center gap-2.5">
            <BarChart3 className="h-6 w-6 text-emerald-400" />
            <h1 className="text-2xl font-semibold tracking-tight">{t.adminMetrics.title}</h1>
            <Badge variant={metrics.databaseConnected ? "success" : "warning"}>
              {metrics.databaseConnected
                ? `${t.adminMetrics.dbOnline} (${metrics.dbLatencyMs ?? 0}ms)`
                : t.adminMetrics.dbOffline}
            </Badge>
          </div>
          <p className="text-sm text-muted-foreground">{t.adminMetrics.subtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <LanguageSwitcher />
          <Link href="/api/admin/metrics">
            <Button variant="outline" size="sm">
              {t.adminMetrics.jsonApiBtn}
            </Button>
          </Link>
          <Link href="/health">
            <Button variant="outline" size="sm">
              {t.common.healthLink}
            </Button>
          </Link>
          <Link href="/workspaces">
            <Button variant="secondary" size="sm">
              {t.common.workspaces}
            </Button>
          </Link>
        </div>
      </header>

      {!metrics.databaseConnected ? (
        <Alert variant="warning">
          <AlertTitle>{t.adminMetrics.dbUnavailableTitle}</AlertTitle>
          <AlertDescription>{t.adminMetrics.dbUnavailableDesc}</AlertDescription>
        </Alert>
      ) : null}

      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>{t.adminMetrics.workspacesCard}</CardDescription>
            <CardTitle className="text-2xl">{totals.workspaces}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {t.adminMetrics.workspacesSub} {totals.realWorkspaces} · Demo: {totals.demoWorkspaces} ·
            API: {totals.activeApiKeys}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription>{t.adminMetrics.leadsCard}</CardDescription>
            <CardTitle className="text-2xl">
              {totals.leads} / {totals.contacts}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {t.adminMetrics.leadsSub} {totals.openLeads} / {totals.wonLeads} / {totals.lostLeads}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription>{t.adminMetrics.revenueCard}</CardDescription>
            <CardTitle className="text-2xl">
              {formatMinorCurrency(totals.wonRevenueMinor)}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {t.adminMetrics.revenueSub} {formatMinorCurrency(totals.totalSpendMinor)}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription>{t.adminMetrics.touchpointsCard}</CardDescription>
            <CardTitle className="text-2xl">
              {totals.touchpoints} / {totals.importJobs}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {t.adminMetrics.touchpointsSub}
          </CardContent>
        </Card>
      </section>

      <section className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <Activity className="h-4 w-4 text-emerald-400" />
              <CardTitle>{t.adminMetrics.topChannelsTitle}</CardTitle>
            </div>
            <CardDescription>{t.adminMetrics.topChannelsDesc}</CardDescription>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t.adminMetrics.colUtmSource}</TableHead>
                  <TableHead className="text-right">{t.adminMetrics.colTouchpoints}</TableHead>
                  <TableHead className="text-right">{t.adminMetrics.colUniqueLeads}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {metrics.topChannels.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={3} className="py-6 text-center text-muted-foreground">
                      {t.adminMetrics.emptyChannels}
                    </TableCell>
                  </TableRow>
                ) : (
                  metrics.topChannels.map((row) => (
                    <TableRow key={row.utm_source}>
                      <TableCell>
                        <Badge variant="outline">{row.utm_source}</Badge>
                      </TableCell>
                      <TableCell className="text-right">{row.touchpoints_count}</TableCell>
                      <TableCell className="text-right">{row.leads_count}</TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <Database className="h-4 w-4 text-emerald-400" />
              <CardTitle>{t.adminMetrics.sourcesTitle}</CardTitle>
            </div>
            <CardDescription>{t.adminMetrics.sourcesDesc}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            <div className="flex flex-wrap gap-2">
              {metrics.touchpointsBySource.length === 0 ? (
                <span className="text-sm text-muted-foreground">
                  {t.adminMetrics.noTouchpoints}
                </span>
              ) : (
                metrics.touchpointsBySource.map((item) => (
                  <Badge key={item.source_type} variant="secondary">
                    {item.source_type}: {item.count}
                  </Badge>
                ))
              )}
            </div>

            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t.adminMetrics.colMonth}</TableHead>
                  <TableHead className="text-right">{t.adminMetrics.colLeadsCreated}</TableHead>
                  <TableHead className="text-right">{t.adminMetrics.colWonDeals}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {metrics.monthlyLeads.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={3} className="py-6 text-center text-muted-foreground">
                      {t.adminMetrics.emptyMonthly}
                    </TableCell>
                  </TableRow>
                ) : (
                  metrics.monthlyLeads.map((row) => (
                    <TableRow key={row.month}>
                      <TableCell className="font-mono text-xs">{row.month}</TableCell>
                      <TableCell className="text-right">{row.leads_count}</TableCell>
                      <TableCell className="text-right">{row.won_count}</TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </section>

      <Card>
        <CardHeader>
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-emerald-400" />
              <CardTitle>{t.adminMetrics.matrixTitle}</CardTitle>
            </div>
            <Badge variant={metrics.telemetry.posthogConfigured ? "success" : "secondary"}>
              {metrics.telemetry.posthogConfigured
                ? t.adminMetrics.posthogActive
                : t.adminMetrics.posthogNotSet}
            </Badge>
          </div>
          <CardDescription>{t.adminMetrics.matrixDesc}</CardDescription>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t.adminMetrics.colEvent}</TableHead>
                <TableHead>{t.adminMetrics.colDistinctId}</TableHead>
                <TableHead>{t.adminMetrics.colAllowedProps}</TableHead>
                <TableHead>{t.adminMetrics.colForbiddenPii}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {POSTHOG_EVENT_MATRIX.map((spec) => (
                <TableRow key={spec.event}>
                  <TableCell className="font-mono text-xs text-emerald-300">
                    {spec.event}
                  </TableCell>
                  <TableCell className="font-mono text-xs">{spec.distinctIdRule}</TableCell>
                  <TableCell className="font-mono text-xs text-zinc-300">
                    {spec.allowedProperties.join(", ")}
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground">
                    {spec.forbiddenPii}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </main>
  );
}
