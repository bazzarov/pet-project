import crypto from "node:crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { PRODUCT_EVENTS, captureTypedServerEvent } from "@/lib/analytics/events";
import {
  DEMO_ANON_SESSION_COOKIE,
  DEMO_WORKSPACE_COOKIE,
} from "@/lib/api/auth";
import { handleApiError } from "@/lib/api/errors";
import { getOrCreateIsolatedDemoWorkspace } from "@/lib/services/demo";

export async function POST() {
  try {
    const cookieStore = await cookies();
    const existingDemoWorkspaceId = cookieStore.get(DEMO_WORKSPACE_COOKIE)?.value;
    const anonSessionId =
      cookieStore.get(DEMO_ANON_SESSION_COOKIE)?.value ?? crypto.randomUUID();

    const { workspaceId, slug } = await getOrCreateIsolatedDemoWorkspace(
      existingDemoWorkspaceId,
    );

    await captureTypedServerEvent(anonSessionId, PRODUCT_EVENTS.DEMO_SESSION_STARTED, {
      workspace_id: workspaceId,
    });

    const response = NextResponse.json(
      {
        workspace_id: workspaceId,
        slug,
        redirect_to: `/workspace/${workspaceId}`,
      },
      { status: 201 },
    );

    const cookieOptions = {
      httpOnly: true,
      sameSite: "lax" as const,
      path: "/",
      maxAge: 60 * 60 * 24 * 7,
      secure: process.env.NODE_ENV === "production",
    };

    response.cookies.set(DEMO_WORKSPACE_COOKIE, workspaceId, cookieOptions);
    response.cookies.set(DEMO_ANON_SESSION_COOKIE, anonSessionId, cookieOptions);

    return response;
  } catch (error) {
    return handleApiError(error);
  }
}
