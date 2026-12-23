import { NextRequest, NextResponse } from "next/server";
import { requireWorkspaceAccess } from "@/lib/api/auth";
import { handleApiError } from "@/lib/api/errors";
import { getWorkspaceAnalytics } from "@/lib/services/analytics";
import { analyticsQuerySchema } from "@/lib/validators/analytics";

interface RouteContext {
  params: Promise<{ workspaceId: string }>;
}

export async function GET(request: NextRequest, context: RouteContext) {
  try {
    const { workspaceId } = await context.params;
    await requireWorkspaceAccess(workspaceId);

    const query = analyticsQuerySchema.parse(
      Object.fromEntries(request.nextUrl.searchParams.entries()),
    );

    const report = await getWorkspaceAnalytics({
      workspaceId,
      attribution: query.attribution,
      from: query.from,
      to: query.to,
    });

    return NextResponse.json(report);
  } catch (error) {
    return handleApiError(error);
  }
}
