"use client";

import { FileUp, Loader2 } from "lucide-react";
import { useMemo, useState, type ChangeEvent } from "react";
import { useI18n } from "@/components/providers/i18n-provider";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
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
import type { ImportJobDto } from "./types";

interface CsvImportTabProps {
  workspaceId: string;
  role: "owner" | "admin" | "member";
  initialJobs: ImportJobDto[];
  onRefresh: () => Promise<void>;
}

const SAMPLE_POS_CSV = `phone,email,full_name,amount,status,utm_source,occurred_at
8 (707) 555-11-05,dana.t@example.kz,Dana Tulegenova,110000,paid,instagram,2026-12-21T10:00:00Z
+77019998877,murat@example.kz,Murat Kairatov,95000,won,2gis,2026-12-22T14:30:00Z
bad-row-no-contact,,Broken Row,-500,paid,,`;

function parsePreview(csvText: string): { headers: string[]; previewRows: string[][] } {
  const lines = csvText
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return { headers: [], previewRows: [] };

  const delimiter = (lines[0]?.includes(";") ?? false) ? ";" : ",";
  const splitLine = (line: string) =>
    line.split(delimiter).map((c) => c.trim().replace(/^"|"$/g, ""));

  const headers = splitLine(lines[0] ?? "");
  const previewRows = lines.slice(1, 6).map(splitLine);
  return { headers, previewRows };
}

export function CsvImportTab({
  workspaceId,
  role,
  initialJobs,
  onRefresh,
}: CsvImportTabProps) {
  const { t } = useI18n();
  const [filename, setFilename] = useState("pos_reconciliation.csv");
  const [csvText, setCsvText] = useState("");
  const [mode, setMode] = useState<"reconcile_won" | "upsert_leads">("reconcile_won");
  const [jobs, setJobs] = useState<ImportJobDto[]>(initialJobs);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastResult, setLastResult] = useState<{
    total_rows: number;
    matched_rows: number;
    created_leads: number;
    errors: Array<{ row: number; message: string }>;
  } | null>(null);

  const [mapping, setMapping] = useState({
    phone: "phone",
    email: "email",
    full_name: "full_name",
    amount: "amount",
    status: "status",
    utm_source: "utm_source",
    occurred_at: "occurred_at",
  });

  const preview = useMemo(() => parsePreview(csvText), [csvText]);

  async function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    setFilename(file.name);
    const text = await file.text();
    setCsvText(text);
  }

  async function handleRunImport() {
    if (!csvText.trim()) {
      setError("Upload a CSV file or load the sample CSV first.");
      return;
    }

    setRunning(true);
    setError(null);
    setLastResult(null);

    try {
      const res = await fetch(`/api/workspaces/${workspaceId}/imports`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          filename,
          mode,
          csv_text: csvText,
          mapping,
        }),
      });
      const data = (await res.json()) as {
        total_rows?: number;
        matched_rows?: number;
        created_leads?: number;
        errors?: Array<{ row: number; message: string }>;
        error?: { message?: string };
      };
      if (!res.ok) {
        setError(data.error?.message ?? "CSV import failed.");
        return;
      }

      setLastResult({
        total_rows: data.total_rows ?? 0,
        matched_rows: data.matched_rows ?? 0,
        created_leads: data.created_leads ?? 0,
        errors: data.errors ?? [],
      });

      const jobsRes = await fetch(`/api/workspaces/${workspaceId}/imports`);
      if (jobsRes.ok) {
        const jobsData = (await jobsRes.json()) as { import_jobs: ImportJobDto[] };
        setJobs(jobsData.import_jobs);
      }

      await onRefresh();
    } catch {
      setError("Network error while executing CSV import.");
    } finally {
      setRunning(false);
    }
  }

  return (
    <div className="space-y-6">
      {role === "member" ? (
        <Alert variant="warning">
          <AlertTitle>{t.csvImport.memberOnlyTitle}</AlertTitle>
          <AlertDescription>{t.csvImport.memberOnlyDesc}</AlertDescription>
        </Alert>
      ) : (
        <Card>
          <CardHeader>
            <CardTitle>{t.csvImport.title}</CardTitle>
            <CardDescription>{t.csvImport.description}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            {error ? (
              <Alert variant="destructive">
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            ) : null}

            <div className="flex flex-wrap items-end gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="csv-file">{t.csvImport.fileLabel}</Label>
                <Input
                  id="csv-file"
                  type="file"
                  accept=".csv,text/csv"
                  onChange={handleFileChange}
                  className="w-72"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="csv-mode">{t.csvImport.modeLabel}</Label>
                <Select
                  id="csv-mode"
                  value={mode}
                  onChange={(e) =>
                    setMode(e.target.value as "reconcile_won" | "upsert_leads")
                  }
                  className="w-64"
                >
                  <option value="reconcile_won">{t.csvImport.modeReconcile}</option>
                  <option value="upsert_leads">{t.csvImport.modeUpsert}</option>
                </Select>
              </div>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setFilename("sample_1c_payments.csv");
                  setCsvText(SAMPLE_POS_CSV);
                }}
              >
                {t.csvImport.loadSampleBtn}
              </Button>
            </div>

            {preview.headers.length > 0 ? (
              <div className="space-y-4">
                <div className="grid gap-3 sm:grid-cols-4">
                  {(
                    [
                      ["phone", t.csvImport.colPhone],
                      ["email", t.csvImport.colEmail],
                      ["amount", t.csvImport.colAmount],
                      ["status", t.csvImport.colStatus],
                    ] as const
                  ).map(([fieldKey, labelText]) => (
                    <div key={fieldKey} className="space-y-1">
                      <Label>{labelText}</Label>
                      <Select
                        value={mapping[fieldKey]}
                        onChange={(e) =>
                          setMapping((prev) => ({ ...prev, [fieldKey]: e.target.value }))
                        }
                      >
                        <option value="">{t.csvImport.ignoreOption}</option>
                        {preview.headers.map((header) => (
                          <option key={header} value={header}>
                            {header}
                          </option>
                        ))}
                      </Select>
                    </div>
                  ))}
                </div>

                <div>
                  <p className="mb-2 text-xs font-medium uppercase tracking-wider text-muted-foreground">
                    {t.csvImport.previewPrefix} {preview.previewRows.length}{" "}
                    {t.csvImport.previewSuffix}
                  </p>
                  <Table>
                    <TableHeader>
                      <TableRow>
                        {preview.headers.map((h) => (
                          <TableHead key={h}>{h}</TableHead>
                        ))}
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {preview.previewRows.map((row, idx) => (
                        <TableRow key={idx}>
                          {preview.headers.map((_, cellIdx) => (
                            <TableCell key={cellIdx} className="text-xs">
                              {row[cellIdx] || "—"}
                            </TableCell>
                          ))}
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>

                <Button onClick={handleRunImport} disabled={running}>
                  {running ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <FileUp className="h-4 w-4" />
                  )}
                  {t.csvImport.runImportBtn}
                </Button>
              </div>
            ) : null}

            {lastResult ? (
              <Alert variant={lastResult.errors.length > 0 ? "warning" : "success"}>
                <AlertTitle>{t.csvImport.completedTitle}</AlertTitle>
                <AlertDescription className="space-y-1">
                  <p>
                    {t.csvImport.totalLabel} {lastResult.total_rows} · {t.csvImport.matchedLabel}{" "}
                    {lastResult.matched_rows} · {t.csvImport.createdLabel} {lastResult.created_leads}{" "}
                    · {t.csvImport.errorsLabel} {lastResult.errors.length}
                  </p>
                  {lastResult.errors.slice(0, 5).map((err) => (
                    <p key={err.row}>
                      {t.csvImport.rowPrefix} {err.row}: {err.message}
                    </p>
                  ))}
                </AlertDescription>
              </Alert>
            ) : null}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>{t.csvImport.auditTitle}</CardTitle>
          <CardDescription>{t.csvImport.auditDesc}</CardDescription>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t.csvImport.colFile}</TableHead>
                <TableHead>{t.csvImport.colStatusHeader}</TableHead>
                <TableHead className="text-right">{t.csvImport.colRows}</TableHead>
                <TableHead className="text-right">{t.csvImport.colMatched}</TableHead>
                <TableHead className="text-right">{t.csvImport.colCreated}</TableHead>
                <TableHead className="text-right">{t.csvImport.colErrors}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {jobs.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={6} className="py-6 text-center text-muted-foreground">
                    {t.csvImport.emptyJobs}
                  </TableCell>
                </TableRow>
              ) : (
                jobs.map((job) => (
                  <TableRow key={job.id}>
                    <TableCell className="font-medium">{job.filename}</TableCell>
                    <TableCell>
                      <Badge variant="success">{job.status}</Badge>
                    </TableCell>
                    <TableCell className="text-right">{job.totalRows}</TableCell>
                    <TableCell className="text-right">{job.matchedRows}</TableCell>
                    <TableCell className="text-right">{job.createdLeads}</TableCell>
                    <TableCell className="text-right">
                      <Badge variant={job.errors.length > 0 ? "warning" : "secondary"}>
                        {job.errors.length}
                      </Badge>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
