import { NextResponse } from "next/server";
import { requireFounderAccess } from "@/lib/api/auth";
import { handleApiError } from "@/lib/api/errors";
import { getPlatformAdminMetrics } from "@/lib/services/admin-metrics";

export async function GET() {
  try {
    await requireFounderAccess();

    const metrics = await getPlatformAdminMetrics();
    return NextResponse.json(metrics);
  } catch (error) {
    return handleApiError(error);
  }
}
