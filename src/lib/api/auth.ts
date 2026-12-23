import crypto from "node:crypto";
import { and, eq } from "drizzle-orm";
import { cookies } from "next/headers";
import { getDb, workspaceMembers, workspaces } from "@/db";
import { AppError } from "@/lib/api/errors";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export type WorkspaceRole = "owner" | "admin" | "member";

export const DEMO_WORKSPACE_COOKIE = "lp_demo_workspace_id";
export const DEMO_ANON_SESSION_COOKIE = "lp_demo_anon_id";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Checks whether a string is a valid RFC-4122 UUID.
 */
export function isValidUuid(value: string): boolean {
  return UUID_REGEX.test(value);
}

/**
 * Throws a 400 INVALID_ID AppError if a route parameter is not a valid UUID.
 */
export function assertValidUuid(value: string, label = "ID"): void {
  if (!isValidUuid(value)) {
    throw new AppError(400, "INVALID_ID", `Invalid ${label} format.`);
  }
}

export interface WorkspaceAccessContext {
  userId: string;
  role: WorkspaceRole;
  isDemoSession: boolean;
  workspace: {
    id: string;
    name: string;
    slug: string;
    plan: "free" | "pro";
    monthlyLeadLimit: number;
    isDemo: boolean;
  };
}

/**
 * Generates a new workspace API key in `lp_live_<random>` format alongside its prefix and SHA-256 hash.
 */
export function generateApiKey(): {
  plaintextKey: string;
  keyPrefix: string;
  keyHash: string;
} {
  const randomPart = crypto.randomBytes(20).toString("hex");
  const plaintextKey = `lp_live_${randomPart}`;
  const keyPrefix = plaintextKey.slice(0, 12);
  const keyHash = hashApiKey(plaintextKey);
  return { plaintextKey, keyPrefix, keyHash };
}

/**
 * Computes the SHA-256 hex digest of an incoming API key.
 */
export function hashApiKey(rawKey: string): string {
  return crypto.createHash("sha256").update(rawKey).digest("hex");
}

/**
 * Extracts a Supabase Auth user ID from the current request session if configured and signed in.
 */
export async function getOptionalAuthenticatedUserId(): Promise<string | null> {
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
    return null;
  }

  try {
    const supabase = await createSupabaseServerClient();
    const {
      data: { user },
      error,
    } = await supabase.auth.getUser();
    if (error || !user) {
      return null;
    }
    return user.id;
  } catch {
    return null;
  }
}

function getConfiguredFounderIds(): string[] {
  return (process.env.FOUNDER_USER_IDS ?? "")
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean);
}

/**
 * Checks whether the current request is allowed to access founder-only internal routes (/admin/metrics).
 * Fail-closed: returns false unless FOUNDER_USER_IDS is configured and matches the authenticated user UUID.
 */
export async function isFounderAuthorized(): Promise<boolean> {
  const configured = getConfiguredFounderIds();
  if (configured.length === 0) {
    return false;
  }

  const userId = await getOptionalAuthenticatedUserId();
  return Boolean(userId && configured.includes(userId));
}

/**
 * Enforces founder access for /api/admin/* routes with 401 when unauthenticated and 403 otherwise.
 */
export async function requireFounderAccess(): Promise<string> {
  const userId = await getOptionalAuthenticatedUserId();
  if (!userId) {
    throw new AppError(401, "UNAUTHORIZED", "Authentication required.");
  }

  const configured = getConfiguredFounderIds();
  if (configured.length === 0 || !configured.includes(userId)) {
    throw new AppError(403, "FORBIDDEN", "Founder access required.");
  }

  return userId;
}

/**
 * Requires an authenticated Supabase user session and returns their UUID.
 */
export async function requireAuthenticatedUserId(): Promise<string> {
  const userId = await getOptionalAuthenticatedUserId();
  if (!userId) {
    throw new AppError(401, "UNAUTHORIZED", "Authentication required.");
  }
  return userId;
}

/**
 * Verifies access to a workspace via either Supabase membership + RBAC or an isolated demo session cookie.
 * Demo cookies can strictly access `isDemo === true` workspaces and never real tenant workspaces.
 */
export async function requireWorkspaceAccess(
  workspaceId: string,
  allowedRoles?: readonly WorkspaceRole[],
): Promise<WorkspaceAccessContext> {
  assertValidUuid(workspaceId, "workspaceId");
  const db = getDb();
  const [workspace] = await db
    .select({
      id: workspaces.id,
      name: workspaces.name,
      slug: workspaces.slug,
      plan: workspaces.plan,
      monthlyLeadLimit: workspaces.monthlyLeadLimit,
      isDemo: workspaces.isDemo,
    })
    .from(workspaces)
    .where(eq(workspaces.id, workspaceId))
    .limit(1);

  if (!workspace) {
    throw new AppError(404, "WORKSPACE_NOT_FOUND", "Workspace not found.");
  }

  const userId = await getOptionalAuthenticatedUserId();
  if (userId) {
    const [membership] = await db
      .select({ role: workspaceMembers.role })
      .from(workspaceMembers)
      .where(
        and(
          eq(workspaceMembers.workspaceId, workspaceId),
          eq(workspaceMembers.userId, userId),
        ),
      )
      .limit(1);

    if (membership) {
      if (allowedRoles && !allowedRoles.includes(membership.role)) {
        throw new AppError(
          403,
          "FORBIDDEN",
          "Your workspace role does not allow this operation.",
        );
      }

      return {
        userId,
        role: membership.role,
        isDemoSession: false,
        workspace,
      };
    }
  }

  const cookieStore = await cookies();
  const demoWorkspaceId = cookieStore.get(DEMO_WORKSPACE_COOKIE)?.value;
  const demoAnonId = cookieStore.get(DEMO_ANON_SESSION_COOKIE)?.value;

  if (
    workspace.isDemo &&
    demoWorkspaceId &&
    isValidUuid(demoWorkspaceId) &&
    demoWorkspaceId === workspace.id
  ) {
    const demoRole: WorkspaceRole = "owner";
    if (allowedRoles && !allowedRoles.includes(demoRole)) {
      throw new AppError(403, "FORBIDDEN", "Operation not allowed.");
    }

    return {
      userId: demoAnonId ?? `demo-${workspace.id}`,
      role: demoRole,
      isDemoSession: true,
      workspace,
    };
  }

  if (!userId) {
    throw new AppError(401, "UNAUTHORIZED", "Authentication required.");
  }

  throw new AppError(403, "FORBIDDEN", "You do not have access to this workspace.");
}
