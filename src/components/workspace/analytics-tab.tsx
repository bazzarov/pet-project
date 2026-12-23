"use client";

import { Loader2, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useI18n } from "@/components/providers/i18n-provider";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { WorkspaceAnalyticsResponse } from "@/lib/services/analytics";
import { formatMinorCurrency } from "@/lib/utils";
import type { AdSpendDto } from "./types";

interface AnalyticsTabProps {
  workspaceId: string;
  role: "owner" | "admin" | "member";
  initialAnalytics: WorkspaceAnalyticsResponse;
  initialSpends: AdSpendDto[];
}

export function AnalyticsTab({
  workspaceId,
  role,
  initialAnalytics,
  initialSpends,
}: AnalyticsTabProps) {
  const { t } = useI18n();
  const [attribution, setAttribution] = useState<"first" | "last">(
    initialAnalytics.attribution_model,
  );
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [report, setReport] = useState<WorkspaceAnalyticsResponse>(initialAnalytics);
  const [spends, setSpends] = useState<AdSpendDto[]>(initialSpends);
  const [loading, setLoading] = useState(false);
  const [savingSpend, setSavingSpend] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [spendForm, setSpendForm] = useState({
    period_month: "2026-12-01",
    utm_source: "instagram",
    utm_campaign: "",
    spend_major: "150000",
    currency: "KZT",
  });

  const fetchAnalytics = useCallback(
    async (model: "first" | "last", from: string, to: string) => {
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams({ attribution: model });
        if (from) params.set("from", from);
        if (to) params.set("to", to);

        const [analyticsRes, spendsRes] = await Promise.all([
          fetch(`/api/workspaces/${workspaceId}/analytics?${params.toString()}`),
          fetch(`/api/workspaces/${workspaceId}/ad-spends`),
        ]);

        if (analyticsRes.ok) {
          setReport((await analyticsRes.json()) as WorkspaceAnalyticsResponse);
        }
        if (spendsRes.ok) {
          const data = (await spendsRes.json()) as { ad_spends: AdSpendDto[] };
          setSpends(data.ad_spends);
        }
      } catch {
        setError("Failed to refresh attribution metrics.");
      } finally {
        setLoading(false);
      }
    },
    [workspaceId],
  );

  useEffect(() => {
    setReport(initialAnalytics);
  }, [initialAnalytics]);

  async function handleSaveSpend(event: FormEvent) {
    event.preventDefault();
    const major = Number(spendForm.spend_major);
    if (!Number.isFinite(major) || major < 0) {
      setError("Spend amount must be non-negative.");
      return;
    }

    setSavingSpend(true);
    setError(null);
    try {
      const res = await fetch(`/api/workspaces/${workspaceId}/ad-spends`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          period_month: spendForm.period_month,
          utm_source: spendForm.utm_source,
          utm_campaign: spendForm.utm_campaign,
          spend_minor: Math.round(major * 100),
          currency: spendForm.currency,
        }),
      });
      if (!res.ok) {
        const data = (await res.json()) as { error?: { message?: string } };
        setError(data.error?.message ?? "Failed to record ad spend.");
        return;
      }
      await fetchAnalytics(attribution, fromDate, toDate);
    } catch {
      setError("Network error while recording ad spend.");
    } finally {
      setSavingSpend(false);
    }
  }

  const s = report.summary;
  const activeModelLabel = attribution === "first" ? t.analytics.firstTouch : t.analytics.lastTouch;

  return (
    <div className="space-y-6">
      {error ? (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}

      <Card className="bg-zinc-900/50">
        <CardContent className="flex flex-wrap items-end justify-between gap-4 pt-6">
          <div className="space-y-1.5">
            <Label>{t.analytics.modelLabel}</Label>
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant={attribution === "first" ? "default" : "outline"}
                onClick={() => {
                  setAttribution("first");
                  void fetchAnalytics("first", fromDate, toDate);
                }}
              >
                {t.analytics.firstTouch}
              </Button>
              <Button
                size="sm"
                variant={attribution === "last" ? "default" : "outline"}
                onClick={() => {
                  setAttribution("last");
                  void fetchAnalytics("last", fromDate, toDate);
                }}
              >
                {t.analytics.lastTouch}
              </Button>
            </div>
          </div>

          <div className="flex flex-wrap items-end gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="from-date">{t.analytics.fromLabel}</Label>
              <Input
                id="from-date"
                type="date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                className="w-40"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="to-date">{t.analytics.toLabel}</Label>
              <Input
                id="to-date"
                type="date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                className="w-40"
              />
            </div>
            <Button
              size="sm"
              variant="secondary"
              disabled={loading}
              onClick={() => void fetchAnalytics(attribution, fromDate, toDate)}
            >
              {loading ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <RefreshCw className="h-4 w-4" />
              )}
              {t.analytics.applyBtn}
            </Button>
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>{t.analytics.leadsWonCard}</CardDescription>
            <CardTitle className="text-2xl">
              {s.leads_count} / {s.won_count}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {t.analytics.conversionPrefix} {(s.conversion_rate * 100).toFixed(1)}%
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription>{t.analytics.revenueSpendCard}</CardDescription>
            <CardTitle className="text-2xl">
              {formatMinorCurrency(s.revenue_minor)}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {t.analytics.adSpendPrefix} {formatMinorCurrency(s.spend_minor)}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription>{t.analytics.cplCacCard}</CardDescription>
            <CardTitle className="text-2xl">
              {formatMinorCurrency(s.cpl_minor)}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {t.analytics.cacPrefix} {formatMinorCurrency(s.cac_minor)}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription>
              {t.analytics.romiCard} ({activeModelLabel})
            </CardDescription>
            <CardTitle className="text-2xl">
              {s.romi_percent === null ? "—" : `${s.romi_percent}%`}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {t.analytics.romiZeroNote}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>{t.analytics.breakdownTitle}</CardTitle>
          <CardDescription>
            {t.analytics.breakdownDescPrefix}: {activeModelLabel}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t.analytics.colUtmSource}</TableHead>
                <TableHead>{t.analytics.colUtmCampaign}</TableHead>
                <TableHead className="text-right">{t.analytics.colLeads}</TableHead>
                <TableHead className="text-right">{t.analytics.colWon}</TableHead>
                <TableHead className="text-right">{t.analytics.colRevenue}</TableHead>
                <TableHead className="text-right">{t.analytics.colSpend}</TableHead>
                <TableHead className="text-right">{t.analytics.colCpl}</TableHead>
                <TableHead className="text-right">{t.analytics.colCac}</TableHead>
                <TableHead className="text-right">{t.analytics.colRomi}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {report.by_channel.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={9} className="py-8 text-center text-muted-foreground">
                    {t.analytics.emptyAnalytics}
                  </TableCell>
                </TableRow>
              ) : (
                report.by_channel.map((row) => (
                  <TableRow key={`${row.utm_source}:${row.utm_campaign}`}>
                    <TableCell>
                      <Badge variant="outline">{row.utm_source}</Badge>
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      {row.utm_campaign || "—"}
                    </TableCell>
                    <TableCell className="text-right">{row.leads_count}</TableCell>
                    <TableCell className="text-right">{row.won_count}</TableCell>
                    <TableCell className="text-right font-mono text-xs">
                      {formatMinorCurrency(row.revenue_minor)}
                    </TableCell>
                    <TableCell className="text-right font-mono text-xs">
                      {formatMinorCurrency(row.spend_minor)}
                    </TableCell>
                    <TableCell className="text-right font-mono text-xs">
                      {formatMinorCurrency(row.cpl_minor)}
                    </TableCell>
                    <TableCell className="text-right font-mono text-xs">
                      {formatMinorCurrency(row.cac_minor)}
                    </TableCell>
                    <TableCell className="text-right font-medium">
                      {row.romi_percent === null ? "—" : `${row.romi_percent}%`}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {role !== "member" ? (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>{t.analytics.recordSpendTitle}</CardTitle>
              <CardDescription>{t.analytics.recordSpendDesc}</CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleSaveSpend} className="space-y-3">
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="spend-month">{t.analytics.periodMonthLabel}</Label>
                    <Input
                      id="spend-month"
                      required
                      pattern="\d{4}-\d{2}-01"
                      value={spendForm.period_month}
                      onChange={(e) =>
                        setSpendForm((p) => ({ ...p, period_month: e.target.value }))
                      }
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="spend-source">{t.analytics.utmSourceLabel}</Label>
                    <Input
                      id="spend-source"
                      required
                      value={spendForm.utm_source}
                      onChange={(e) =>
                        setSpendForm((p) => ({ ...p, utm_source: e.target.value }))
                      }
                    />
                  </div>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="spend-campaign">{t.analytics.utmCampaignLabel}</Label>
                    <Input
                      id="spend-campaign"
                      placeholder="almaty_dental_dec"
                      value={spendForm.utm_campaign}
                      onChange={(e) =>
                        setSpendForm((p) => ({ ...p, utm_campaign: e.target.value }))
                      }
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="spend-amount">
                      {t.analytics.spendLabel} ({spendForm.currency})
                    </Label>
                    <Input
                      id="spend-amount"
                      type="number"
                      min={0}
                      step="0.01"
                      required
                      value={spendForm.spend_major}
                      onChange={(e) =>
                        setSpendForm((p) => ({ ...p, spend_major: e.target.value }))
                      }
                    />
                  </div>
                </div>
                <Button type="submit" disabled={savingSpend}>
                  {savingSpend ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    t.analytics.saveSpendBtn
                  )}
                </Button>
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>{t.analytics.recordedBudgetsTitle}</CardTitle>
              <CardDescription>{t.analytics.recordedBudgetsDesc}</CardDescription>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t.analytics.colMonth}</TableHead>
                    <TableHead>{t.analytics.colSourceCampaign}</TableHead>
                    <TableHead className="text-right">{t.analytics.colSpend}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {spends.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={3} className="py-6 text-center text-muted-foreground">
                        {t.analytics.emptySpends}
                      </TableCell>
                    </TableRow>
                  ) : (
                    spends.map((sp) => (
                      <TableRow key={sp.id}>
                        <TableCell className="font-mono text-xs">{sp.periodMonth}</TableCell>
                        <TableCell>
                          <span className="font-medium">{sp.utmSource}</span>
                          {sp.utmCampaign ? (
                            <span className="text-xs text-muted-foreground"> / {sp.utmCampaign}</span>
                          ) : null}
                        </TableCell>
                        <TableCell className="text-right font-mono text-xs">
                          {formatMinorCurrency(sp.spendMinor, sp.currency)}
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </div>
      ) : null}
    </div>
  );
}
