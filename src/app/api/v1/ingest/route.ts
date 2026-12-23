import { and, eq, isNull } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";
import { apiKeys, getDb } from "@/db";
import { hashApiKey } from "@/lib/api/auth";
import { AppError, handleApiError } from "@/lib/api/errors";
import { checkRateLimit } from "@/lib/rate-limit";
import { ingestLeadForWorkspace } from "@/lib/services/ingestion";
import { ingestLeadSchema } from "@/lib/validators/ingest";

function extractApiKey(request: NextRequest): string | null {
  const xApiKey = request.headers.get("x-api-key")?.trim();
  if (xApiKey) {
    return xApiKey;
  }

  const authHeader = request.headers.get("authorization")?.trim();
  if (authHeader && authHeader.toLowerCase().startsWith("bearer ")) {
    return authHeader.slice(7).trim();
  }

  return null;
}

export async function POST(request: NextRequest) {
  try {
    const rawKey = extractApiKey(request);
    if (!rawKey || !rawKey.startsWith("lp_live_")) {
      throw new AppError(401, "INVALID_API_KEY", "Invalid or missing API key.");
    }

    const keyHash = hashApiKey(rawKey);
    const db = getDb();

    const [apiKeyRecord] = await db
      .select({
        id: apiKeys.id,
        workspaceId: apiKeys.workspaceId,
      })
      .from(apiKeys)
      .where(and(eq(apiKeys.keyHash, keyHash), isNull(apiKeys.revokedAt)))
      .limit(1);

    if (!apiKeyRecord) {
      throw new AppError(401, "INVALID_API_KEY", "Invalid or revoked API key.");
    }

    const clientIp =
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
    const rate = checkRateLimit(`ingest:${apiKeyRecord.id}:${clientIp}`, 120, 60_000);
    if (!rate.allowed) {
      throw new AppError(
        429,
        "RATE_LIMIT_EXCEEDED",
        `Rate limit exceeded. Retry after ${rate.retryAfterSeconds}s.`,
      );
    }

    const rawBodyText = await request.text();
    if (Buffer.byteLength(rawBodyText, "utf8") > 64 * 1024) {
      throw new AppError(413, "PAYLOAD_TOO_LARGE", "Payload exceeds 64 KB limit.");
    }

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(rawBodyText);
    } catch {
      throw new AppError(400, "INVALID_JSON", "Request body must be valid JSON.");
    }

    const parsedInput = ingestLeadSchema.parse(parsedJson);
    const headerIdempotencyKey = request.headers.get("idempotency-key")?.trim();
    const effectiveIdempotencyKey = headerIdempotencyKey || parsedInput.idempotency_key || null;

    await db
      .update(apiKeys)
      .set({ lastUsedAt: new Date() })
      .where(eq(apiKeys.id, apiKeyRecord.id));

    const result = await ingestLeadForWorkspace({
      workspaceId: apiKeyRecord.workspaceId,
      input: {
        ...parsedInput,
        idempotency_key: effectiveIdempotencyKey,
      },
      rawPayload:
        typeof parsedJson === "object" && parsedJson !== null
          ? (parsedJson as Record<string, unknown>)
          : undefined,
    });

    return NextResponse.json(result, {
      status: result.idempotent_replay ? 200 : 201,
    });
  } catch (error) {
    return handleApiError(error);
  }
}
