"use client";

import { Check, Copy, KeyRound, Loader2, Send, Trash2 } from "lucide-react";
import { useState, type FormEvent } from "react";
import { useI18n } from "@/components/providers/i18n-provider";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import type { ApiKeyDto } from "./types";

interface IntegrationsTabProps {
  workspaceId: string;
  role: "owner" | "admin" | "member";
  initialKeys: ApiKeyDto[];
  appUrl: string;
  onRefresh: () => Promise<void>;
}

export function IntegrationsTab({
  workspaceId,
  role,
  initialKeys,
  appUrl,
  onRefresh,
}: IntegrationsTabProps) {
  const { t } = useI18n();
  const [keys, setKeys] = useState<ApiKeyDto[]>(initialKeys);
  const [keyName, setKeyName] = useState("");
  const [creating, setCreating] = useState(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [revealedKey, setRevealedKey] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [testPayload, setTestPayload] = useState(
    JSON.stringify(
      {
        full_name: "Aibek Nurpeisov",
        phone: "8 (701) 555-12-34",
        email: "aibek@example.kz",
        title: "Course: Fullstack TypeScript",
        amount_minor: 15000000,
        currency: "KZT",
        utm_source: "instagram",
        utm_medium: "cpc",
        utm_campaign: "almaty_winter_2026",
        idempotency_key: `demo-webhook-${Date.now()}`,
      },
      null,
      2,
    ),
  );
  const [testApiKey, setTestApiKey] = useState("");
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<string | null>(null);

  async function refreshKeys() {
    const res = await fetch(`/api/workspaces/${workspaceId}/api-keys`);
    if (res.ok) {
      const data = (await res.json()) as { api_keys: ApiKeyDto[] };
      setKeys(data.api_keys);
    }
  }

  async function handleCreateKey(event: FormEvent) {
    event.preventDefault();
    setCreating(true);
    setError(null);
    try {
      const res = await fetch(`/api/workspaces/${workspaceId}/api-keys`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: keyName }),
      });
      const data = (await res.json()) as {
        plaintext_key?: string;
        error?: { message?: string };
      };
      if (!res.ok || !data.plaintext_key) {
        setError(data.error?.message ?? "Failed to create API key.");
        return;
      }

      setRevealedKey(data.plaintext_key);
      setTestApiKey(data.plaintext_key);
      setKeyName("");
      await refreshKeys();
    } catch {
      setError("Network error while creating API key.");
    } finally {
      setCreating(false);
    }
  }

  async function handleRevokeKey(keyId: string) {
    setRevokingId(keyId);
    setError(null);
    try {
      const res = await fetch(`/api/workspaces/${workspaceId}/api-keys/${keyId}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        const data = (await res.json()) as { error?: { message?: string } };
        setError(data.error?.message ?? "Failed to revoke API key.");
        return;
      }
      await refreshKeys();
    } catch {
      setError("Network error while revoking key.");
    } finally {
      setRevokingId(null);
    }
  }

  async function handleSendTestWebhook(event: FormEvent) {
    event.preventDefault();
    setTesting(true);
    setTestResult(null);
    try {
      const res = await fetch("/api/v1/ingest", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": testApiKey.trim(),
        },
        body: testPayload,
      });
      const text = await res.text();
      setTestResult(`HTTP ${res.status}\n${text}`);
      if (res.ok) {
        await onRefresh();
      }
    } catch {
      setTestResult("Network error while sending test webhook.");
    } finally {
      setTesting(false);
    }
  }

  const curlSnippet = `curl -X POST ${appUrl}/api/v1/ingest \\
  -H "Content-Type: application/json" \\
  -H "x-api-key: ${revealedKey ?? "lp_live_your_api_key"}" \\
  -H "Idempotency-Key: form-submission-123" \\
  -d '${JSON.stringify({
    full_name: "Aibek Nurpeisov",
    phone: "8 (701) 555-12-34",
    email: "aibek@example.kz",
    utm_source: "instagram",
    utm_campaign: "almaty_winter_2026",
  })}'`;

  if (role === "member") {
    return (
      <Alert variant="warning">
        <AlertTitle>{t.integrations.memberOnlyTitle}</AlertTitle>
        <AlertDescription>{t.integrations.memberOnlyDesc}</AlertDescription>
      </Alert>
    );
  }

  return (
    <div className="space-y-6">
      {error ? (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>{t.integrations.generateTitle}</CardTitle>
            <CardDescription>{t.integrations.generateDesc}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <form onSubmit={handleCreateKey} className="flex gap-2">
              <Input
                required
                placeholder={t.integrations.keyPlaceholder}
                value={keyName}
                onChange={(e) => setKeyName(e.target.value)}
              />
              <Button type="submit" disabled={creating}>
                {creating ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <KeyRound className="h-4 w-4" />
                )}
                {t.integrations.createKeyBtn}
              </Button>
            </form>

            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t.integrations.colLabel}</TableHead>
                  <TableHead>{t.integrations.colPrefix}</TableHead>
                  <TableHead>{t.integrations.colStatus}</TableHead>
                  <TableHead className="text-right">{t.integrations.colAction}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {keys.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={4} className="py-6 text-center text-muted-foreground">
                      {t.integrations.emptyKeys}
                    </TableCell>
                  </TableRow>
                ) : (
                  keys.map((key) => (
                    <TableRow key={key.id}>
                      <TableCell className="font-medium">{key.name}</TableCell>
                      <TableCell className="font-mono text-xs">{key.key_prefix}...</TableCell>
                      <TableCell>
                        {key.revoked_at ? (
                          <Badge variant="destructive">{t.integrations.statusRevoked}</Badge>
                        ) : (
                          <Badge variant="success">{t.integrations.statusActive}</Badge>
                        )}
                      </TableCell>
                      <TableCell className="text-right">
                        {!key.revoked_at ? (
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={revokingId === key.id}
                            onClick={() => handleRevokeKey(key.id)}
                          >
                            <Trash2 className="h-4 w-4 text-red-400" />
                            {t.integrations.revokeBtn}
                          </Button>
                        ) : null}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{t.integrations.testerTitle}</CardTitle>
            <CardDescription>{t.integrations.testerDesc}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <pre className="overflow-x-auto rounded-lg border border-border bg-zinc-950 p-3 text-xs text-emerald-300">
              {curlSnippet}
            </pre>

            <form onSubmit={handleSendTestWebhook} className="space-y-3">
              <div className="space-y-1.5">
                <Label htmlFor="test-api-key">{t.integrations.apiKeyInputLabel}</Label>
                <Input
                  id="test-api-key"
                  required
                  placeholder="lp_live_..."
                  value={testApiKey}
                  onChange={(e) => setTestApiKey(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="test-payload">{t.integrations.payloadLabel}</Label>
                <Textarea
                  id="test-payload"
                  rows={8}
                  className="font-mono text-xs"
                  value={testPayload}
                  onChange={(e) => setTestPayload(e.target.value)}
                />
              </div>
              <Button type="submit" disabled={testing || !testApiKey.trim()}>
                {testing ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Send className="h-4 w-4" />
                )}
                {t.integrations.sendTestBtn}
              </Button>
            </form>

            {testResult ? (
              <pre className="overflow-x-auto rounded-lg border border-border bg-zinc-950 p-3 text-xs text-zinc-200">
                {testResult}
              </pre>
            ) : null}
          </CardContent>
        </Card>
      </div>

      <Dialog open={Boolean(revealedKey)} onOpenChange={(open) => !open && setRevealedKey(null)}>
        <DialogHeader>
          <DialogTitle>{t.integrations.modalTitle}</DialogTitle>
          <DialogDescription>{t.integrations.modalDesc}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="flex items-center gap-2 rounded-md border border-emerald-500/30 bg-zinc-950 p-3 font-mono text-xs text-emerald-300">
            <span className="flex-1 break-all">{revealedKey}</span>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                if (revealedKey) {
                  void navigator.clipboard.writeText(revealedKey);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 2000);
                }
              }}
            >
              {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
            </Button>
          </div>
          <Button className="w-full" onClick={() => setRevealedKey(null)}>
            {t.integrations.modalConfirmBtn}
          </Button>
        </div>
      </Dialog>
    </div>
  );
}
