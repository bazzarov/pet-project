import { asc, eq } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";
import { getDb, pipelineStages, workspaces } from "@/db";
import { requireWorkspaceAccess } from "@/lib/api/auth";
import { handleApiError } from "@/lib/api/errors";

interface RouteContext {
  params: Promise<{ workspaceId: string }>;
}

export async function GET(_request: NextRequest, context: RouteContext) {
  try {
    const { workspaceId } = await context.params;
    const access = await requireWorkspaceAccess(workspaceId);
    const db = getDb();

    const stages = await db
      .select()
      .from(pipelineStages)
      .where(eq(pipelineStages.workspaceId, workspaceId))
      .orderBy(asc(pipelineStages.position));

    return NextResponse.json({
      workspace: access.workspace,
      role: access.role,
      is_demo_session: access.isDemoSession,
      stages,
    });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function DELETE(_request: NextRequest, context: RouteContext) {
  try {
    const { workspaceId } = await context.params;
    await requireWorkspaceAccess(workspaceId, ["owner"]);
    const db = getDb();

    await db.delete(workspaces).where(eq(workspaces.id, workspaceId));

    return NextResponse.json({ deleted: true, id: workspaceId });
  } catch (error) {
    return handleApiError(error);
  }
}
