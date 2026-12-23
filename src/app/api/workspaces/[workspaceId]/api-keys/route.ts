import { desc, eq } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";
import { apiKeys, getDb } from "@/db";
import { PRODUCT_EVENTS, captureTypedServerEvent } from "@/lib/analytics/events";
import { generateApiKey, requireWorkspaceAccess } from "@/lib/api/auth";
import { AppError, handleApiError } from "@/lib/api/errors";
import { createApiKeySchema } from "@/lib/validators/workspace";

interface RouteContext {
  params: Promise<{ workspaceId: string }>;
}

export async function GET(_request: NextRequest, context: RouteContext) {
  try {
    const { workspaceId } = await context.params;
    await requireWorkspaceAccess(workspaceId, ["owner", "admin"]);
    const db = getDb();

    const keys = await db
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
      .orderBy(desc(apiKeys.createdAt));

    return NextResponse.json({ api_keys: keys });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: NextRequest, context: RouteContext) {
  try {
    const { workspaceId } = await context.params;
    const access = await requireWorkspaceAccess(workspaceId, ["owner", "admin"]);
    const body = await request.json();
    const input = createApiKeySchema.parse(body);

    const { plaintextKey, keyPrefix, keyHash } = generateApiKey();
    const db = getDb();

    const [created] = await db
      .insert(apiKeys)
      .values({
        workspaceId,
        name: input.name,
        keyPrefix,
        keyHash,
      })
      .returning({
        id: apiKeys.id,
        name: apiKeys.name,
        key_prefix: apiKeys.keyPrefix,
        created_at: apiKeys.createdAt,
      });

    if (!created) {
      throw new AppError(500, "API_KEY_CREATE_FAILED", "Failed to create API key.");
    }

    await captureTypedServerEvent(access.userId, PRODUCT_EVENTS.API_KEY_CREATED, {
      workspace_id: workspaceId,
      key_prefix: keyPrefix,
    });

    return NextResponse.json(
      {
        ...created,
        plaintext_key: plaintextKey,
      },
      { status: 201 },
    );
  } catch (error) {
    return handleApiError(error);
  }
}
