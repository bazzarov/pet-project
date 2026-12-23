import { and, eq } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";
import { apiKeys, getDb } from "@/db";
import { PRODUCT_EVENTS, captureTypedServerEvent } from "@/lib/analytics/events";
import { assertValidUuid, requireWorkspaceAccess } from "@/lib/api/auth";
import { AppError, handleApiError } from "@/lib/api/errors";

interface RouteContext {
  params: Promise<{ workspaceId: string; keyId: string }>;
}

export async function DELETE(_request: NextRequest, context: RouteContext) {
  try {
    const { workspaceId, keyId } = await context.params;
    assertValidUuid(keyId, "keyId");
    const access = await requireWorkspaceAccess(workspaceId, ["owner", "admin"]);
    const db = getDb();

    const [updated] = await db
      .update(apiKeys)
      .set({ revokedAt: new Date() })
      .where(and(eq(apiKeys.id, keyId), eq(apiKeys.workspaceId, workspaceId)))
      .returning({
        id: apiKeys.id,
        key_prefix: apiKeys.keyPrefix,
        revoked_at: apiKeys.revokedAt,
      });

    if (!updated) {
      throw new AppError(404, "API_KEY_NOT_FOUND", "API key not found.");
    }

    await captureTypedServerEvent(access.userId, PRODUCT_EVENTS.API_KEY_REVOKED, {
      workspace_id: workspaceId,
      key_prefix: updated.key_prefix,
    });

    return NextResponse.json({
      id: updated.id,
      revoked_at: updated.revoked_at,
    });
  } catch (error) {
    return handleApiError(error);
  }
}
