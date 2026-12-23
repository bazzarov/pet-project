import { and, desc, eq, ilike, inArray, or, sql } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";
import { contacts, getDb, leads, pipelineStages, touchpoints } from "@/db";
import { requireWorkspaceAccess } from "@/lib/api/auth";
import { AppError, handleApiError } from "@/lib/api/errors";
import { ingestLeadForWorkspace } from "@/lib/services/ingestion";
import { escapeCsvCell } from "@/lib/utils";
import { ingestLeadSchema } from "@/lib/validators/ingest";
import { listLeadsQuerySchema } from "@/lib/validators/lead";

interface RouteContext {
  params: Promise<{ workspaceId: string }>;
}

export async function GET(request: NextRequest, context: RouteContext) {
  try {
    const { workspaceId } = await context.params;
    const access = await requireWorkspaceAccess(workspaceId);

    const searchParams = Object.fromEntries(request.nextUrl.searchParams.entries());
    const query = listLeadsQuerySchema.parse(searchParams);

    if (query.format === "csv" && access.role === "member") {
      throw new AppError(
        403,
        "FORBIDDEN",
        "Members cannot perform bulk CSV exports.",
      );
    }

    const db = getDb();
    const conditions = [eq(leads.workspaceId, workspaceId)];

    if (query.stage_id) {
      conditions.push(eq(leads.stageId, query.stage_id));
    }

    if (query.q) {
      const pattern = `%${query.q}%`;
      conditions.push(
        or(
          ilike(leads.title, pattern),
          ilike(contacts.fullName, pattern),
          ilike(contacts.phoneE164, pattern),
          ilike(contacts.emailLower, pattern),
        )!,
      );
    }

    if (query.utm_source) {
      conditions.push(
        sql`EXISTS (
          SELECT 1 FROM public.touchpoints t
          WHERE t.lead_id = ${leads.id}
            AND t.workspace_id = ${workspaceId}
            AND t.utm_source = ${query.utm_source}
        )`,
      );
    }

    const offset = (query.page - 1) * query.limit;

    const rows = await db
      .select({
        id: leads.id,
        title: leads.title,
        stage_id: leads.stageId,
        stage_name: pipelineStages.name,
        stage_type: pipelineStages.stageType,
        amount_minor: leads.amountMinor,
        currency: leads.currency,
        assigned_to: leads.assignedTo,
        closed_at: leads.closedAt,
        created_at: leads.createdAt,
        updated_at: leads.updatedAt,
        contact_id: contacts.id,
        full_name: contacts.fullName,
        phone_e164: contacts.phoneE164,
        email_lower: contacts.emailLower,
      })
      .from(leads)
      .innerJoin(contacts, eq(leads.contactId, contacts.id))
      .innerJoin(pipelineStages, eq(leads.stageId, pipelineStages.id))
      .where(and(...conditions))
      .orderBy(desc(leads.createdAt))
      .limit(query.format === "csv" ? 1000 : query.limit)
      .offset(query.format === "csv" ? 0 : offset);

    const leadIds = rows.map((r) => r.id);
    const touchpointMap = new Map<
      string,
      Array<{
        id: string;
        source_type: string;
        utm_source: string | null;
        utm_medium: string | null;
        utm_campaign: string | null;
        occurred_at: Date;
      }>
    >();

    if (leadIds.length > 0) {
      const tpRows = await db
        .select({
          id: touchpoints.id,
          lead_id: touchpoints.leadId,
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
        const list = touchpointMap.get(tp.lead_id) ?? [];
        list.push({
          id: tp.id,
          source_type: tp.source_type,
          utm_source: tp.utm_source,
          utm_medium: tp.utm_medium,
          utm_campaign: tp.utm_campaign,
          occurred_at: tp.occurred_at,
        });
        touchpointMap.set(tp.lead_id, list);
      }
    }

    if (query.format === "csv") {
      const header = [
        "lead_id",
        "title",
        "stage",
        "stage_type",
        "amount_minor",
        "currency",
        "full_name",
        "phone_e164",
        "email_lower",
        "first_utm_source",
        "last_utm_source",
        "created_at",
        "closed_at",
      ].join(",");

      const lines = rows.map((row) => {
        const tps = touchpointMap.get(row.id) ?? [];
        const firstUtm = tps[0]?.utm_source ?? "";
        const lastUtm = tps[tps.length - 1]?.utm_source ?? "";

        return [
          escapeCsvCell(row.id),
          escapeCsvCell(row.title),
          escapeCsvCell(row.stage_name),
          escapeCsvCell(row.stage_type),
          escapeCsvCell(row.amount_minor),
          escapeCsvCell(row.currency),
          escapeCsvCell(row.full_name),
          escapeCsvCell(row.phone_e164),
          escapeCsvCell(row.email_lower),
          escapeCsvCell(firstUtm),
          escapeCsvCell(lastUtm),
          escapeCsvCell(row.created_at.toISOString()),
          escapeCsvCell(row.closed_at ? row.closed_at.toISOString() : ""),
        ].join(",");
      });

      return new NextResponse([header, ...lines].join("\n"), {
        status: 200,
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="leadpulse-leads.csv"`,
        },
      });
    }

    const enriched = rows.map((row) => {
      const tps = touchpointMap.get(row.id) ?? [];
      return {
        ...row,
        first_touch: tps[0] ?? null,
        last_touch: tps[tps.length - 1] ?? null,
        touchpoints: tps,
      };
    });

    return NextResponse.json({
      leads: enriched,
      page: query.page,
      limit: query.limit,
    });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: NextRequest, context: RouteContext) {
  try {
    const { workspaceId } = await context.params;
    await requireWorkspaceAccess(workspaceId);
    const body = await request.json();
    const input = ingestLeadSchema.parse({
      ...(typeof body === "object" && body !== null ? body : {}),
      source_type:
        typeof body === "object" && body !== null && "source_type" in body
          ? (body as { source_type?: unknown }).source_type
          : "manual",
    });

    const result = await ingestLeadForWorkspace({
      workspaceId,
      input,
      rawPayload:
        typeof body === "object" && body !== null
          ? (body as Record<string, unknown>)
          : undefined,
    });

    return NextResponse.json(result, {
      status: result.idempotent_replay ? 200 : 201,
    });
  } catch (error) {
    return handleApiError(error);
  }
}
