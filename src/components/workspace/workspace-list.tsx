"use client";

import { ArrowRight, Building2, Loader2, Plus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { useI18n } from "@/components/providers/i18n-provider";
import { TryDemoButton } from "@/components/try-demo-button";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { slugify } from "@/lib/utils";

export interface WorkspaceSummaryItem {
  id: string;
  name: string;
  slug: string;
  plan: "free" | "pro";
  monthlyLeadLimit: number;
  isDemo: boolean;
  role: "owner" | "admin" | "member";
}

interface WorkspaceListProps {
  initialWorkspaces: WorkspaceSummaryItem[];
  isAuthenticated: boolean;
}

export function WorkspaceList({ initialWorkspaces, isAuthenticated }: WorkspaceListProps) {
  const router = useRouter();
  const { t } = useI18n();
  const [items, setItems] = useState<WorkspaceSummaryItem[]>(initialWorkspaces);
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function handleNameChange(value: string) {
    setName(value);
    setSlug(slugify(value));
  }

  async function handleCreateWorkspace(event: FormEvent) {
    event.preventDefault();
    setCreating(true);
    setError(null);
    try {
      const response = await fetch("/api/workspaces", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, slug }),
      });
      const data = (await response.json()) as {
        workspace?: Omit<WorkspaceSummaryItem, "role">;
        error?: { message?: string };
      };
      if (!response.ok || !data.workspace) {
        setError(data.error?.message ?? t.workspacesPage.createError);
        return;
      }

      const createdItem: WorkspaceSummaryItem = {
        ...data.workspace,
        role: "owner",
      };
      setItems((prev) => [createdItem, ...prev]);
      setName("");
      setSlug("");
      router.push(`/workspace/${createdItem.id}`);
      router.refresh();
    } catch {
      setError(t.workspacesPage.networkError);
    } finally {
      setCreating(false);
    }
  }

  return (
    <div className="space-y-8">
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <h2 className="text-lg font-semibold">{t.workspacesPage.availableTitle}</h2>
          {items.length === 0 ? (
            <Card>
              <CardContent className="flex flex-col items-start gap-4 p-6">
                <p className="text-sm text-muted-foreground">{t.workspacesPage.emptyText}</p>
                <TryDemoButton />
              </CardContent>
            </Card>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              {items.map((ws) => (
                <Card key={ws.id} className="flex flex-col justify-between bg-zinc-900/50">
                  <CardHeader>
                    <div className="flex items-center justify-between gap-2">
                      <Building2 className="h-4 w-4 text-emerald-400" />
                      <div className="flex items-center gap-1.5">
                        {ws.isDemo ? (
                          <Badge variant="warning">{t.workspacesPage.demoBadge}</Badge>
                        ) : null}
                        <Badge variant="outline">{ws.plan.toUpperCase()}</Badge>
                        <Badge variant="secondary">{ws.role}</Badge>
                      </div>
                    </div>
                    <CardTitle className="pt-2">{ws.name}</CardTitle>
                    <CardDescription>
                      /{ws.slug} · {ws.monthlyLeadLimit.toLocaleString()}{" "}
                      {t.workspacesPage.leadsPerMonth}
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    <Link href={`/workspace/${ws.id}`}>
                      <Button className="w-full" size="sm">
                        {t.common.openWorkspace}
                        <ArrowRight className="h-4 w-4" />
                      </Button>
                    </Link>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </div>

        <Card>
          <CardHeader>
            <CardTitle>{t.workspacesPage.createTitle}</CardTitle>
            <CardDescription>{t.workspacesPage.createDescription}</CardDescription>
          </CardHeader>
          <CardContent>
            {!isAuthenticated ? (
              <div className="space-y-4">
                <p className="text-sm text-muted-foreground">{t.workspacesPage.signInPrompt}</p>
                <div className="flex flex-col gap-2">
                  <Link href="/login">
                    <Button className="w-full">{t.common.signIn}</Button>
                  </Link>
                  <TryDemoButton variant="outline" className="w-full" />
                </div>
              </div>
            ) : (
              <form onSubmit={handleCreateWorkspace} className="space-y-4">
                {error ? (
                  <Alert variant="destructive">
                    <AlertDescription>{error}</AlertDescription>
                  </Alert>
                ) : null}
                <div className="space-y-2">
                  <Label htmlFor="ws-name">{t.workspacesPage.businessNameLabel}</Label>
                  <Input
                    id="ws-name"
                    required
                    placeholder={t.workspacesPage.businessNamePlaceholder}
                    value={name}
                    onChange={(e) => handleNameChange(e.target.value)}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="ws-slug">{t.workspacesPage.slugLabel}</Label>
                  <Input
                    id="ws-slug"
                    required
                    placeholder="medclinic-almaty"
                    value={slug}
                    onChange={(e) => setSlug(slugify(e.target.value))}
                  />
                </div>
                <Button type="submit" className="w-full" disabled={creating}>
                  {creating ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Plus className="h-4 w-4" />
                  )}
                  {t.workspacesPage.createBtn}
                </Button>
              </form>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
