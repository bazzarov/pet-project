import { desc, eq } from "drizzle-orm";
import { ArrowLeft } from "lucide-react";
import { cookies } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { LanguageSwitcher } from "@/components/language-switcher";
import { Button } from "@/components/ui/button";
import {
  WorkspaceList,
  type WorkspaceSummaryItem,
} from "@/components/workspace/workspace-list";
import { getDb, workspaceMembers, workspaces } from "@/db";
import {
  DEMO_WORKSPACE_COOKIE,
  getOptionalAuthenticatedUserId,
  isValidUuid,
} from "@/lib/api/auth";
import { getServerI18n } from "@/lib/i18n/server";

export const dynamic = "force-dynamic";

export default async function WorkspacesPage() {
  const { t } = await getServerI18n();
  const userId = await getOptionalAuthenticatedUserId();
  const cookieStore = await cookies();
  const demoWorkspaceId = cookieStore.get(DEMO_WORKSPACE_COOKIE)?.value;

  if (!userId && !demoWorkspaceId) {
    redirect("/login");
  }

  const items: WorkspaceSummaryItem[] = [];

  if (process.env.DATABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY) {
    try {
      const db = getDb();
      if (userId) {
        const memberRows = await db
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

        items.push(...memberRows);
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
    } catch {
      // Gracefully render empty list when DB is unavailable.
    }
  }

  return (
    <main className="mx-auto min-h-screen max-w-6xl space-y-8 px-6 py-10">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <Link href="/">
            <Button variant="ghost" size="sm" className="-ml-3">
              <ArrowLeft className="h-4 w-4" />
              {t.common.backToHome}
            </Button>
          </Link>
          <h1 className="text-2xl font-semibold tracking-tight">{t.workspacesPage.title}</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <LanguageSwitcher />
          <Link href="/login">
            <Button variant="outline" size="sm">
              {t.common.signIn}
            </Button>
          </Link>
        </div>
      </div>

      <WorkspaceList initialWorkspaces={items} isAuthenticated={Boolean(userId)} />
    </main>
  );
}
