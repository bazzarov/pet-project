"use client";

import { ArrowLeft, BarChart3, FileSpreadsheet, Kanban, Webhook } from "lucide-react";
import Link from "next/link";
import { useCallback, useState } from "react";
import { LanguageSwitcher } from "@/components/language-switcher";
import { useI18n } from "@/components/providers/i18n-provider";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { WorkspaceAnalyticsResponse } from "@/lib/services/analytics";
import { AnalyticsTab } from "./analytics-tab";
import { CsvImportTab } from "./csv-import-tab";
import { IntegrationsTab } from "./integrations-tab";
import { PipelineTab } from "./pipeline-tab";
import type {
  AdSpendDto,
  ApiKeyDto,
  ImportJobDto,
  LeadDto,
  PipelineStageDto,
} from "./types";

interface WorkspaceConsoleProps {
  workspace: {
    id: string;
    name: string;
    slug: string;
    plan: "free" | "pro";
    monthlyLeadLimit: number;
    isDemo: boolean;
  };
  role: "owner" | "admin" | "member";
  isDemoSession: boolean;
  appUrl: string;
  stages: PipelineStageDto[];
  initialLeads: LeadDto[];
  initialAnalytics: WorkspaceAnalyticsResponse;
  initialSpends: AdSpendDto[];
  initialKeys: ApiKeyDto[];
  initialImportJobs: ImportJobDto[];
}

export function WorkspaceConsole({
  workspace,
  role,
  isDemoSession,
  appUrl,
  stages,
  initialLeads,
  initialAnalytics,
  initialSpends,
  initialKeys,
  initialImportJobs,
}: WorkspaceConsoleProps) {
  const { t } = useI18n();
  const [leads, setLeads] = useState<LeadDto[]>(initialLeads);
  const [analytics, setAnalytics] = useState<WorkspaceAnalyticsResponse>(initialAnalytics);

  const refreshWorkspaceData = useCallback(async () => {
    const [leadsRes, analyticsRes] = await Promise.all([
      fetch(`/api/workspaces/${workspace.id}/leads?limit=100`),
      fetch(`/api/workspaces/${workspace.id}/analytics?attribution=${analytics.attribution_model}`),
    ]);

    if (leadsRes.ok) {
      const data = (await leadsRes.json()) as { leads: LeadDto[] };
      setLeads(data.leads);
    }
    if (analyticsRes.ok) {
      setAnalytics((await analyticsRes.json()) as WorkspaceAnalyticsResponse);
    }
  }, [workspace.id, analytics.attribution_model]);

  const quotaExceeded = leads.length >= workspace.monthlyLeadLimit;

  return (
    <main className="mx-auto min-h-screen max-w-7xl space-y-6 px-6 py-8">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Link href="/workspaces">
              <Button variant="ghost" size="sm" className="-ml-3">
                <ArrowLeft className="h-4 w-4" />
                {t.common.workspaces}
              </Button>
            </Link>
            <Badge variant="outline">{workspace.plan.toUpperCase()}</Badge>
            <Badge variant="secondary">{role}</Badge>
            {isDemoSession ? (
              <Badge variant="warning">{t.workspaceConsole.demoBadge}</Badge>
            ) : null}
          </div>
          <h1 className="text-2xl font-semibold tracking-tight">{workspace.name}</h1>
          <p className="text-xs text-muted-foreground">
            /{workspace.slug} · {leads.length} / {workspace.monthlyLeadLimit}{" "}
            {t.workspaceConsole.monthlyLeadsLabel}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <LanguageSwitcher />
          <Link href="/workspaces">
            <Button variant="outline" size="sm">
              {t.common.workspaces}
            </Button>
          </Link>
        </div>
      </header>

      {isDemoSession ? (
        <Alert variant="default">
          <AlertTitle>{t.workspaceConsole.demoBannerTitle}</AlertTitle>
          <AlertDescription>{t.workspaceConsole.demoBannerDesc}</AlertDescription>
        </Alert>
      ) : null}

      {quotaExceeded ? (
        <Alert variant="warning">
          <AlertTitle>{t.workspaceConsole.quotaTitle}</AlertTitle>
          <AlertDescription>{t.workspaceConsole.quotaDesc}</AlertDescription>
        </Alert>
      ) : null}

      <Tabs defaultValue="pipeline">
        <TabsList>
          <TabsTrigger value="pipeline">
            <Kanban className="h-4 w-4" />
            {t.workspaceConsole.tabPipeline} ({leads.length})
          </TabsTrigger>
          <TabsTrigger value="analytics">
            <BarChart3 className="h-4 w-4" />
            {t.workspaceConsole.tabAnalytics}
          </TabsTrigger>
          <TabsTrigger value="csv">
            <FileSpreadsheet className="h-4 w-4" />
            {t.workspaceConsole.tabCsv}
          </TabsTrigger>
          <TabsTrigger value="integrations">
            <Webhook className="h-4 w-4" />
            {t.workspaceConsole.tabIntegrations}
          </TabsTrigger>
        </TabsList>

        <TabsContent value="pipeline">
          <PipelineTab
            workspaceId={workspace.id}
            role={role}
            stages={stages}
            leads={leads}
            onRefresh={refreshWorkspaceData}
          />
        </TabsContent>

        <TabsContent value="analytics">
          <AnalyticsTab
            workspaceId={workspace.id}
            role={role}
            initialAnalytics={analytics}
            initialSpends={initialSpends}
          />
        </TabsContent>

        <TabsContent value="csv">
          <CsvImportTab
            workspaceId={workspace.id}
            role={role}
            initialJobs={initialImportJobs}
            onRefresh={refreshWorkspaceData}
          />
        </TabsContent>

        <TabsContent value="integrations">
          <IntegrationsTab
            workspaceId={workspace.id}
            role={role}
            initialKeys={initialKeys}
            appUrl={appUrl}
            onRefresh={refreshWorkspaceData}
          />
        </TabsContent>
      </Tabs>
    </main>
  );
}
