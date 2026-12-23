import { and, asc, desc, eq, inArray } from "drizzle-orm";
import Link from "next/link";
import { notFound } from "next/navigation";
import { TryDemoButton } from "@/components/try-demo-button";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type {
  AdSpendDto,
  ApiKeyDto,
  ImportJobDto,
  LeadDto,
  TouchpointDto,
} from "@/components/workspace/types";
import { WorkspaceConsole } from "@/components/workspace/workspace-console";
import {
  adSpends,
  apiKeys,
  contacts,
  getDb,
  importJobs,
  leads,
  pipelineStages,
  touchpoints,
} from "@/db";
import { requireWorkspaceAccess } from "@/lib/api/auth";
import { AppError } from "@/lib/api/errors";
import { getServerI18n } from "@/lib/i18n/server";
import { getWorkspaceAnalytics } from "@/lib/services/analytics";

export const dynamic = "force-dynamic";

interface WorkspacePageProps {
  params: Promise<{ workspaceId: string }>;
}

export default async function WorkspacePage({ params }: WorkspacePageProps) {
  const { workspaceId } = await params;
  const { t } = await getServerI18n();

  let access;
  try {
    access = await requireWorkspaceAccess(workspaceId);
  } catch (error) {
    if (error instanceof AppError && (error.status === 404 || error.status === 400)) {
      notFound();
    }
    return (
      <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-6 py-12">
        <Card>
          <CardHeader>
            <CardTitle>{t.workspaceConsole.accessTitle}</CardTitle>
            <CardDescription>{t.workspaceConsole.accessDesc}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <Link href="/login">
              <Button className="w-full">{t.common.signIn}</Button>
            </Link>
            <TryDemoButton variant="outline" className="w-full" />
          </CardContent>
        </Card>
      </main>
    );
  }

  const db = getDb();

  const stages = await db
    .select({
      id: pipelineStages.id,
      name: pipelineStages.name,
      position: pipelineStages.position,
      stageType: pipelineStages.stageType,
    })
    .from(pipelineStages)
    .where(eq(pipelineStages.workspaceId, workspaceId))
    .orderBy(asc(pipelineStages.position));

  const leadRows = await db
    .select({
      id: leads.id,
      title: leads.title,
      stage_id: leads.stageId,
      stage_name: pipelineStages.name,
      stage_type: pipelineStages.stageType,
      amount_minor: leads.amountMinor,
      currency: leads.currency,
      closed_at: leads.closedAt,
      created_at: leads.createdAt,
      full_name: contacts.fullName,
      phone_e164: contacts.phoneE164,
      email_lower: contacts.emailLower,
    })
    .from(leads)
    .innerJoin(contacts, eq(leads.contactId, contacts.id))
    .innerJoin(pipelineStages, eq(leads.stageId, pipelineStages.id))
    .where(eq(leads.workspaceId, workspaceId))
    .orderBy(desc(leads.createdAt))
    .limit(100);

  const leadIds = leadRows.map((l) => l.id);
  const touchpointMap = new Map<string, TouchpointDto[]>();

  if (leadIds.length > 0) {
    const tpRows = await db
      .select({
        id: touchpoints.id,
        leadId: touchpoints.leadId,
        source_type: touchpoints.sourceType,
        utm_source: touchpoints.utmSource,
        utm_medium: touchpoints.utmMedium,
        utm_campaign: touchpoints.utmCampaign,
        occurred_at: touchpoints.occurredAt,
      })
      .from(touchpoints)
      .where(
        and(
          eq(touchpoints.workspaceId, workspaceId),
          inArray(touchpoints.leadId, leadIds),
        ),
      )
      .orderBy(touchpoints.occurredAt);

    for (const tp of tpRows) {
      const list = touchpointMap.get(tp.leadId) ?? [];
      list.push({
        id: tp.id,
        source_type: tp.source_type,
        utm_source: tp.utm_source,
        utm_medium: tp.utm_medium,
        utm_campaign: tp.utm_campaign,
        occurred_at: tp.occurred_at.toISOString(),
      });
      touchpointMap.set(tp.leadId, list);
    }
  }

  const initialLeads: LeadDto[] = leadRows.map((row) => {
    const tps = touchpointMap.get(row.id) ?? [];
    return {
      id: row.id,
      title: row.title,
      stage_id: row.stage_id,
      stage_name: row.stage_name,
      stage_type: row.stage_type,
      amount_minor: row.amount_minor,
      currency: row.currency,
      closed_at: row.closed_at ? row.closed_at.toISOString() : null,
      created_at: row.created_at.toISOString(),
      full_name: row.full_name,
      phone_e164: row.phone_e164,
      email_lower: row.email_lower,
      first_touch: tps[0] ?? null,
      last_touch: tps[tps.length - 1] ?? null,
      touchpoints: tps,
    };
  });

  const [initialAnalytics, spendRows, keyRows, jobRows] = await Promise.all([
    getWorkspaceAnalytics({ workspaceId, attribution: "first" }),
    db
      .select()
      .from(adSpends)
      .where(eq(adSpends.workspaceId, workspaceId))
      .orderBy(desc(adSpends.periodMonth), adSpends.utmSource),
    access.role === "member"
      ? Promise.resolve([])
      : db
          .select({
            id: apiKeys.id,
            name: apiKeys.name,
            key_prefix: apiKeys.keyPrefix,
            last_used_at: apiKeys.lastUsedAt,
            revoked_at: apiKeys.revokedAt,
            created_at: apiKeys.createdAt,
          })
          .from(apiKeys)
          .where(eq(apiKeys.workspaceId, workspaceId))
          .orderBy(desc(apiKeys.createdAt)),
    db
      .select()
      .from(importJobs)
      .where(eq(importJobs.workspaceId, workspaceId))
      .orderBy(desc(importJobs.createdAt))
      .limit(20),
  ]);

  const initialSpends: AdSpendDto[] = spendRows.map((s) => ({
    id: s.id,
    periodMonth: s.periodMonth,
    utmSource: s.utmSource,
    utmCampaign: s.utmCampaign,
    spendMinor: s.spendMinor,
    currency: s.currency,
  }));

  const initialKeys: ApiKeyDto[] = keyRows.map((k) => ({
    id: k.id,
    name: k.name,
    key_prefix: k.key_prefix,
    last_used_at: k.last_used_at ? k.last_used_at.toISOString() : null,
    revoked_at: k.revoked_at ? k.revoked_at.toISOString() : null,
    created_at: k.created_at.toISOString(),
  }));

  const initialImportJobs: ImportJobDto[] = jobRows.map((j) => ({
    id: j.id,
    filename: j.filename,
    status: j.status,
    totalRows: j.totalRows,
    matchedRows: j.matchedRows,
    createdLeads: j.createdLeads,
    errors: j.errors,
    createdAt: j.createdAt.toISOString(),
  }));

  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";

  return (
    <WorkspaceConsole
      workspace={access.workspace}
      role={access.role}
      isDemoSession={access.isDemoSession}
      appUrl={appUrl}
      stages={stages}
      initialLeads={initialLeads}
      initialAnalytics={initialAnalytics}
      initialSpends={initialSpends}
      initialKeys={initialKeys}
      initialImportJobs={initialImportJobs}
    />
  );
}
