import { and, eq } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";
import { getDb, leads, pipelineStages } from "@/db";
import { PRODUCT_EVENTS, captureTypedServerEvent } from "@/lib/analytics/events";
import { assertValidUuid, requireWorkspaceAccess } from "@/lib/api/auth";
import { AppError, handleApiError } from "@/lib/api/errors";
import { updateLeadSchema } from "@/lib/validators/lead";

interface RouteContext {
  params: Promise<{ workspaceId: string; leadId: string }>;
}

export async function PATCH(request: NextRequest, context: RouteContext) {
  try {
    const { workspaceId, leadId } = await context.params;
    assertValidUuid(leadId, "leadId");
    const access = await requireWorkspaceAccess(workspaceId);
    const body = await request.json();
    const input = updateLeadSchema.parse(body);

    const db = getDb();

    const [existingLead] = await db
      .select({
        id: leads.id,
        stageId: leads.stageId,
        amountMinor: leads.amountMinor,
        closedAt: leads.closedAt,
        fromStageType: pipelineStages.stageType,
      })
      .from(leads)
      .innerJoin(pipelineStages, eq(leads.stageId, pipelineStages.id))
      .where(and(eq(leads.id, leadId), eq(leads.workspaceId, workspaceId)))
      .limit(1);

    if (!existingLead) {
      throw new AppError(404, "LEAD_NOT_FOUND", "Lead not found in workspace.");
    }

    let nextStageType = existingLead.fromStageType;
    let nextClosedAt = existingLead.closedAt;

    if (input.stage_id) {
      const [targetStage] = await db
        .select({
          id: pipelineStages.id,
          stageType: pipelineStages.stageType,
        })
        .from(pipelineStages)
        .where(
          and(
            eq(pipelineStages.id, input.stage_id),
            eq(pipelineStages.workspaceId, workspaceId),
          ),
        )
        .limit(1);

      if (!targetStage) {
        throw new AppError(400, "INVALID_STAGE", "Target stage does not belong to this workspace.");
      }

      nextStageType = targetStage.stageType;
      if (targetStage.stageType === "open") {
        nextClosedAt = null;
      } else if (existingLead.fromStageType === "open" || !existingLead.closedAt) {
        nextClosedAt = new Date();
      }
    }

    const effectiveAmount =
      input.amount_minor !== undefined ? input.amount_minor : existingLead.amountMinor;

    const [updated] = await db
      .update(leads)
      .set({
        ...(input.stage_id ? { stageId: input.stage_id, closedAt: nextClosedAt } : {}),
        ...(input.amount_minor !== undefined ? { amountMinor: input.amount_minor } : {}),
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.assigned_to !== undefined ? { assignedTo: input.assigned_to } : {}),
        updatedAt: new Date(),
      })
      .where(and(eq(leads.id, leadId), eq(leads.workspaceId, workspaceId)))
      .returning();

    if (input.stage_id && input.stage_id !== existingLead.stageId) {
      await captureTypedServerEvent(access.userId, PRODUCT_EVENTS.LEAD_STAGE_CHANGED, {
        workspace_id: workspaceId,
        lead_id: leadId,
        from_stage_type: existingLead.fromStageType,
        to_stage_type: nextStageType,
        has_amount: effectiveAmount > 0,
      });
    }

    return NextResponse.json({
      lead: updated,
      stage_type: nextStageType,
    });
  } catch (error) {
    return handleApiError(error);
  }
}
