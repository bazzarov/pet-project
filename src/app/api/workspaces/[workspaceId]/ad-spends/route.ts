import { desc, eq } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";
import { adSpends, getDb } from "@/db";
import { PRODUCT_EVENTS, captureTypedServerEvent } from "@/lib/analytics/events";
import { requireWorkspaceAccess } from "@/lib/api/auth";
import { handleApiError } from "@/lib/api/errors";
import { adSpendUpsertSchema } from "@/lib/validators/analytics";

interface RouteContext {
  params: Promise<{ workspaceId: string }>;
}

export async function GET(_request: NextRequest, context: RouteContext) {
  try {
    const { workspaceId } = await context.params;
    await requireWorkspaceAccess(workspaceId);
    const db = getDb();

    const rows = await db
      .select()
      .from(adSpends)
      .where(eq(adSpends.workspaceId, workspaceId))
      .orderBy(desc(adSpends.periodMonth), adSpends.utmSource);

    return NextResponse.json({ ad_spends: rows });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PUT(request: NextRequest, context: RouteContext) {
  try {
    const { workspaceId } = await context.params;
    const access = await requireWorkspaceAccess(workspaceId, ["owner", "admin"]);
    const body = await request.json();
    const input = adSpendUpsertSchema.parse(body);

    const db = getDb();
    const [upserted] = await db
      .insert(adSpends)
      .values({
        workspaceId,
        periodMonth: input.period_month,
        utmSource: input.utm_source,
        utmCampaign: input.utm_campaign,
        spendMinor: input.spend_minor,
        currency: input.currency,
      })
      .onConflictDoUpdate({
        target: [
          adSpends.workspaceId,
          adSpends.periodMonth,
          adSpends.utmSource,
          adSpends.utmCampaign,
        ],
        set: {
          spendMinor: input.spend_minor,
          currency: input.currency,
        },
      })
      .returning();

    await captureTypedServerEvent(access.userId, PRODUCT_EVENTS.AD_SPEND_RECORDED, {
      workspace_id: workspaceId,
      period_month: input.period_month,
      utm_source: input.utm_source,
      currency: input.currency,
    });

    return NextResponse.json({ ad_spend: upserted });
  } catch (error) {
    return handleApiError(error);
  }
}
