"use client";

import { Download, Loader2, Plus, Search } from "lucide-react";
import { useState, type FormEvent } from "react";
import { useI18n } from "@/components/providers/i18n-provider";
import { Alert, AlertDescription } from "@/components/ui/alert";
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
import { Select } from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatMinorCurrency } from "@/lib/utils";
import type { LeadDto, PipelineStageDto } from "./types";

interface PipelineTabProps {
  workspaceId: string;
  role: "owner" | "admin" | "member";
  stages: PipelineStageDto[];
  leads: LeadDto[];
  onRefresh: () => Promise<void>;
}

export function PipelineTab({
  workspaceId,
  role,
  stages,
  leads,
  onRefresh,
}: PipelineTabProps) {
  const { t } = useI18n();
  const [search, setSearch] = useState("");
  const [stageFilter, setStageFilter] = useState<string>("all");
  const [utmFilter, setUtmFilter] = useState<string>("all");
  const [savingId, setSavingId] = useState<string | null>(null);
  const [selectedLead, setSelectedLead] = useState<LeadDto | null>(null);
  const [editAmountMajor, setEditAmountMajor] = useState<string>("");
  const [addOpen, setAddOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [newLead, setNewLead] = useState({
    full_name: "",
    phone: "",
    email: "",
    title: "",
    amount_major: "",
    utm_source: "instagram",
    utm_campaign: "",
  });

  const utmSources = Array.from(
    new Set(
      leads
        .flatMap((lead) => lead.touchpoints.map((tp) => tp.utm_source))
        .filter((s): s is string => Boolean(s)),
    ),
  );

  const filteredLeads = leads.filter((lead) => {
    if (stageFilter !== "all" && lead.stage_id !== stageFilter) return false;
    if (
      utmFilter !== "all" &&
      !lead.touchpoints.some((tp) => tp.utm_source === utmFilter)
    ) {
      return false;
    }
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      const haystack = [lead.title, lead.full_name, lead.phone_e164, lead.email_lower]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      if (!haystack.includes(q)) return false;
    }
    return true;
  });

  async function handleStageChange(leadId: string, stageId: string) {
    setSavingId(leadId);
    setError(null);
    try {
      const res = await fetch(`/api/workspaces/${workspaceId}/leads/${leadId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ stage_id: stageId }),
      });
      if (!res.ok) {
        const data = (await res.json()) as { error?: { message?: string } };
        setError(data.error?.message ?? "Failed to update lead stage.");
        return;
      }
      await onRefresh();
    } catch {
      setError("Network error while updating stage.");
    } finally {
      setSavingId(null);
    }
  }

  async function handleSaveAmount(event: FormEvent) {
    event.preventDefault();
    if (!selectedLead) return;
    const major = Number(editAmountMajor);
    if (!Number.isFinite(major) || major < 0) {
      setError("Amount must be a valid non-negative number.");
      return;
    }
    setSavingId(selectedLead.id);
    setError(null);
    try {
      const res = await fetch(
        `/api/workspaces/${workspaceId}/leads/${selectedLead.id}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ amount_minor: Math.round(major * 100) }),
        },
      );
      if (!res.ok) {
        const data = (await res.json()) as { error?: { message?: string } };
        setError(data.error?.message ?? "Failed to save deal amount.");
        return;
      }
      setSelectedLead(null);
      await onRefresh();
    } catch {
      setError("Network error while saving amount.");
    } finally {
      setSavingId(null);
    }
  }

  async function handleCreateManualLead(event: FormEvent) {
    event.preventDefault();
    setCreating(true);
    setError(null);
    try {
      const amountMajor = newLead.amount_major ? Number(newLead.amount_major) : 0;
      const res = await fetch(`/api/workspaces/${workspaceId}/leads`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          full_name: newLead.full_name || null,
          phone: newLead.phone || null,
          email: newLead.email || null,
          title: newLead.title || null,
          amount_minor:
            Number.isFinite(amountMajor) && amountMajor > 0
              ? Math.round(amountMajor * 100)
              : 0,
          source_type: "manual",
          utm_source: newLead.utm_source || null,
          utm_campaign: newLead.utm_campaign || null,
        }),
      });
      const data = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) {
        setError(data.error?.message ?? "Failed to create lead.");
        return;
      }
      setAddOpen(false);
      setNewLead({
        full_name: "",
        phone: "",
        email: "",
        title: "",
        amount_major: "",
        utm_source: "instagram",
        utm_campaign: "",
      });
      await onRefresh();
    } catch {
      setError("Network error while creating lead.");
    } finally {
      setCreating(false);
    }
  }

  return (
    <div className="space-y-6">
      {error ? (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-5">
        {stages.map((stage) => {
          const stageLeads = leads.filter((l) => l.stage_id === stage.id);
          const stageTotal = stageLeads.reduce((acc, l) => acc + l.amount_minor, 0);
          return (
            <Card key={stage.id} className="bg-zinc-900/50">
              <CardHeader className="p-4">
                <div className="flex items-center justify-between gap-2">
                  <CardTitle className="text-sm">{stage.name}</CardTitle>
                  <Badge
                    variant={
                      stage.stageType === "won"
                        ? "success"
                        : stage.stageType === "lost"
                          ? "destructive"
                          : "secondary"
                    }
                  >
                    {stageLeads.length}
                  </Badge>
                </div>
                <CardDescription className="text-xs">
                  {formatMinorCurrency(stageTotal)}
                </CardDescription>
              </CardHeader>
            </Card>
          );
        })}
      </div>

      <Card>
        <CardHeader className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>{t.pipeline.title}</CardTitle>
            <CardDescription>{t.pipeline.description}</CardDescription>
          </div>
          <div className="flex flex-wrap gap-2">
            {role !== "member" ? (
              <a href={`/api/workspaces/${workspaceId}/leads?format=csv`}>
                <Button variant="outline" size="sm">
                  <Download className="h-4 w-4" />
                  {t.pipeline.exportCsv}
                </Button>
              </a>
            ) : null}
            <Button size="sm" onClick={() => setAddOpen(true)}>
              <Plus className="h-4 w-4" />
              {t.pipeline.addLead}
            </Button>
          </div>
        </CardHeader>

        <CardContent className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="relative">
              <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-muted-foreground" />
              <Input
                className="pl-9"
                placeholder={t.pipeline.searchPlaceholder}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <Select value={stageFilter} onChange={(e) => setStageFilter(e.target.value)}>
              <option value="all">{t.pipeline.allStages}</option>
              {stages.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>
            <Select value={utmFilter} onChange={(e) => setUtmFilter(e.target.value)}>
              <option value="all">{t.pipeline.allUtmSources}</option>
              {utmSources.map((src) => (
                <option key={src} value={src}>
                  {src}
                </option>
              ))}
            </Select>
          </div>

          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t.pipeline.colLeadContact}</TableHead>
                <TableHead>{t.pipeline.colTouchpoints}</TableHead>
                <TableHead>{t.pipeline.colStage}</TableHead>
                <TableHead className="text-right">{t.pipeline.colAmount}</TableHead>
                <TableHead className="text-right">{t.pipeline.colActions}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredLeads.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={5} className="py-8 text-center text-muted-foreground">
                    {t.pipeline.emptyLeads}
                  </TableCell>
                </TableRow>
              ) : (
                filteredLeads.map((lead) => (
                  <TableRow key={lead.id}>
                    <TableCell>
                      <div className="font-medium text-foreground">{lead.title}</div>
                      <div className="text-xs text-muted-foreground">
                        {lead.full_name ?? t.pipeline.unnamed} ·{" "}
                        {lead.phone_e164 ?? lead.email_lower ?? "—"}
                      </div>
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge variant="outline">
                          {t.pipeline.firstTouchShort}: {lead.first_touch?.utm_source ?? "direct"}
                        </Badge>
                        {lead.touchpoints.length > 1 ? (
                          <Badge variant="secondary">
                            {t.pipeline.lastTouchShort}: {lead.last_touch?.utm_source ?? "direct"} (
                            {lead.touchpoints.length})
                          </Badge>
                        ) : null}
                      </div>
                    </TableCell>
                    <TableCell>
                      <Select
                        value={lead.stage_id}
                        disabled={savingId === lead.id}
                        onChange={(e) => handleStageChange(lead.id, e.target.value)}
                        className="h-8 w-36 text-xs"
                      >
                        {stages.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name}
                          </option>
                        ))}
                      </Select>
                    </TableCell>
                    <TableCell className="text-right font-mono text-xs">
                      {formatMinorCurrency(lead.amount_minor, lead.currency)}
                    </TableCell>
                    <TableCell className="text-right">
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          setSelectedLead(lead);
                          setEditAmountMajor(String(lead.amount_minor / 100));
                        }}
                      >
                        {t.pipeline.inspectBtn}
                      </Button>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Dialog open={Boolean(selectedLead)} onOpenChange={(open) => !open && setSelectedLead(null)}>
        {selectedLead ? (
          <div className="space-y-4">
            <DialogHeader>
              <DialogTitle>{selectedLead.title}</DialogTitle>
              <DialogDescription>
                {selectedLead.full_name ?? t.pipeline.unnamed} · {selectedLead.phone_e164 ?? "—"} ·{" "}
                {selectedLead.email_lower ?? "—"}
              </DialogDescription>
            </DialogHeader>

            <form onSubmit={handleSaveAmount} className="space-y-3">
              <Label htmlFor="deal-amount">
                {t.pipeline.dealAmountLabel} ({selectedLead.currency})
              </Label>
              <div className="flex gap-2">
                <Input
                  id="deal-amount"
                  type="number"
                  min={0}
                  step="0.01"
                  value={editAmountMajor}
                  onChange={(e) => setEditAmountMajor(e.target.value)}
                />
                <Button type="submit" disabled={savingId === selectedLead.id}>
                  {savingId === selectedLead.id ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    t.common.save
                  )}
                </Button>
              </div>
            </form>

            <div className="space-y-2 pt-2">
              <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                {t.pipeline.touchpointHistoryTitle} ({selectedLead.touchpoints.length})
              </p>
              <div className="max-h-48 space-y-2 overflow-y-auto">
                {selectedLead.touchpoints.map((tp, index) => (
                  <div
                    key={tp.id}
                    className="flex items-center justify-between rounded-md border border-border bg-zinc-950/60 px-3 py-2 text-xs"
                  >
                    <div>
                      <span className="font-medium">
                        #{index + 1} {tp.utm_source ?? "direct"}
                      </span>
                      {tp.utm_campaign ? (
                        <span className="text-muted-foreground"> / {tp.utm_campaign}</span>
                      ) : null}
                      <span className="ml-2 text-muted-foreground">({tp.source_type})</span>
                    </div>
                    <span className="text-muted-foreground">
                      {new Date(tp.occurred_at).toLocaleDateString()}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        ) : null}
      </Dialog>

      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogHeader>
          <DialogTitle>{t.pipeline.addModalTitle}</DialogTitle>
          <DialogDescription>{t.pipeline.addModalDesc}</DialogDescription>
        </DialogHeader>
        <form onSubmit={handleCreateManualLead} className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="lead-name">{t.pipeline.fullNameLabel}</Label>
              <Input
                id="lead-name"
                placeholder="Алия Нурпеисова"
                value={newLead.full_name}
                onChange={(e) => setNewLead((p) => ({ ...p, full_name: e.target.value }))}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="lead-phone">{t.pipeline.phoneLabel}</Label>
              <Input
                id="lead-phone"
                placeholder="8 (701) 555-12-34"
                value={newLead.phone}
                onChange={(e) => setNewLead((p) => ({ ...p, phone: e.target.value }))}
              />
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="lead-email">{t.pipeline.emailLabel}</Label>
              <Input
                id="lead-email"
                type="email"
                placeholder="aliya@example.kz"
                value={newLead.email}
                onChange={(e) => setNewLead((p) => ({ ...p, email: e.target.value }))}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="lead-amount">{t.pipeline.estimatedValueLabel}</Label>
              <Input
                id="lead-amount"
                type="number"
                min={0}
                placeholder="150000"
                value={newLead.amount_major}
                onChange={(e) => setNewLead((p) => ({ ...p, amount_major: e.target.value }))}
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="lead-title">{t.pipeline.dealTitleLabel}</Label>
            <Input
              id="lead-title"
              placeholder="Консультация"
              value={newLead.title}
              onChange={(e) => setNewLead((p) => ({ ...p, title: e.target.value }))}
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="lead-utm-src">{t.pipeline.utmSourceLabel}</Label>
              <Input
                id="lead-utm-src"
                placeholder="instagram"
                value={newLead.utm_source}
                onChange={(e) => setNewLead((p) => ({ ...p, utm_source: e.target.value }))}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="lead-utm-camp">{t.pipeline.utmCampaignLabel}</Label>
              <Input
                id="lead-utm-camp"
                placeholder="almaty_winter_2026"
                value={newLead.utm_campaign}
                onChange={(e) => setNewLead((p) => ({ ...p, utm_campaign: e.target.value }))}
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setAddOpen(false)}>
              {t.common.cancel}
            </Button>
            <Button type="submit" disabled={creating}>
              {creating ? <Loader2 className="h-4 w-4 animate-spin" /> : t.pipeline.createLeadBtn}
            </Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
