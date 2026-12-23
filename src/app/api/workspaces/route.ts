import { desc, eq } from "drizzle-orm";
import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import { getDb, pipelineStages, workspaceMembers, workspaces } from "@/db";
import { PRODUCT_EVENTS, captureTypedServerEvent } from "@/lib/analytics/events";
import {
  DEMO_WORKSPACE_COOKIE,
  getOptionalAuthenticatedUserId,
  isValidUuid,
  requireAuthenticatedUserId,
} from "@/lib/api/auth";
import { AppError, handleApiError } from "@/lib/api/errors";
import { DEFAULT_PIPELINE_STAGES } from "@/lib/services/demo";
import { createWorkspaceSchema } from "@/lib/validators/workspace";

export async function GET() {
  try {
    const userId = await getOptionalAuthenticatedUserId();
    const cookieStore = await cookies();
    const demoWorkspaceId = cookieStore.get(DEMO_WORKSPACE_COOKIE)?.value;

    const db = getDb();
    const items: Array<{
      id: string;
      name: string;
      slug: string;
      plan: "free" | "pro";
      monthlyLeadLimit: number;
      isDemo: boolean;
      role: "owner" | "admin" | "member";
    }> = [];

    if (userId) {
      const memberWorkspaces = await db
        .select({
          id: workspaces.id,
          name: workspaces.name,
          slug: workspaces.slug,
          plan: workspaces.plan,
          monthlyLeadLimit: workspaces.monthlyLeadLimit,
          isDemo: workspaces.isDemo,
          role: workspaceMembers.role,
        })
        .from(workspaceMembers)
        .innerJoin(workspaces, eq(workspaceMembers.workspaceId, workspaces.id))
        .where(eq(workspaceMembers.userId, userId))
        .orderBy(desc(workspaces.createdAt));

      items.push(...memberWorkspaces);
    }

    if (demoWorkspaceId && isValidUuid(demoWorkspaceId) && !items.some((w) => w.id === demoWorkspaceId)) {
      const [demoWs] = await db
        .select({
          id: workspaces.id,
          name: workspaces.name,
          slug: workspaces.slug,
          plan: workspaces.plan,
          monthlyLeadLimit: workspaces.monthlyLeadLimit,
          isDemo: workspaces.isDemo,
        })
        .from(workspaces)
        .where(eq(workspaces.id, demoWorkspaceId))
        .limit(1);

      if (demoWs && demoWs.isDemo) {
        items.push({ ...demoWs, role: "owner" });
      }
    }

    return NextResponse.json({ workspaces: items });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const userId = await requireAuthenticatedUserId();
    const body = await request.json();
    const input = createWorkspaceSchema.parse(body);

    const db = getDb();

    const [existingSlug] = await db
      .select({ id: workspaces.id })
      .from(workspaces)
      .where(eq(workspaces.slug, input.slug))
      .limit(1);

    if (existingSlug) {
      throw new AppError(409, "SLUG_ALREADY_EXISTS", "Workspace slug is already taken.");
    }

    const created = await db.transaction(async (tx) => {
      const [workspace] = await tx
        .insert(workspaces)
        .values({
          name: input.name,
          slug: input.slug,
          plan: "free",
          monthlyLeadLimit: 200,
          isDemo: false,
        })
        .returning();

      if (!workspace) {
        throw new AppError(500, "WORKSPACE_CREATE_FAILED", "Failed to create workspace.");
      }

      await tx.insert(workspaceMembers).values({
        workspaceId: workspace.id,
        userId,
        role: "owner",
      });

      const stages = await tx
        .insert(pipelineStages)
        .values(
          DEFAULT_PIPELINE_STAGES.map((stage) => ({
            workspaceId: workspace.id,
            name: stage.name,
            position: stage.position,
            stageType: stage.stageType,
          })),
        )
        .returning();

      return { workspace, stages };
    });

    await captureTypedServerEvent(userId, PRODUCT_EVENTS.WORKSPACE_CREATED, {
      workspace_id: created.workspace.id,
      plan: created.workspace.plan,
    });

    return NextResponse.json(
      {
        workspace: created.workspace,
        stages: created.stages,
      },
      { status: 201 },
    );
  } catch (error) {
    return handleApiError(error);
  }
}
