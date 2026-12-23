import { and, asc, desc, eq, or } from "drizzle-orm";
import { contacts, getDb, importJobs, leads, pipelineStages } from "@/db";
import { PRODUCT_EVENTS, captureTypedServerEvent } from "@/lib/analytics/events";
import { AppError } from "@/lib/api/errors";
import { normalizeEmail, normalizePhone } from "@/lib/phone";
import { ingestLeadForWorkspace } from "@/lib/services/ingestion";
import { csvRowInputSchema, type CsvColumnMapping } from "@/lib/validators/import";

export const MAX_CSV_BYTES = 5 * 1024 * 1024;
export const MAX_CSV_ROWS = 5000;

/**
 * Parses CSV text into header + object rows, supporting quoted values and comma/semicolon delimiters.
 */
export function parseCsvText(csvText: string): {
  headers: string[];
  rows: Array<Record<string, string>>;
} {
  const normalized = csvText.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const lines: string[][] = [];
  let currentRow: string[] = [];
  let currentCell = "";
  let inQuotes = false;

  const firstLine = normalized.split("\n")[0] ?? "";
  const delimiter =
    (firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? ";" : ",";

  for (let i = 0; i < normalized.length; i += 1) {
    const ch = normalized[i] ?? "";
    const next = normalized[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        currentCell += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        currentCell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      currentRow.push(currentCell.trim());
      currentCell = "";
    } else if (ch === "\n") {
      currentRow.push(currentCell.trim());
      if (currentRow.some((cell) => cell.length > 0)) {
        lines.push(currentRow);
      }
      currentRow = [];
      currentCell = "";
    } else {
      currentCell += ch;
    }
  }

  if (currentCell.length > 0 || currentRow.length > 0) {
    currentRow.push(currentCell.trim());
    if (currentRow.some((cell) => cell.length > 0)) {
      lines.push(currentRow);
    }
  }

  if (lines.length === 0) {
    return { headers: [], rows: [] };
  }

  const headers = lines[0] ?? [];
  const dataLines = lines.slice(1);
  if (dataLines.length > MAX_CSV_ROWS) {
    throw new AppError(
      422,
      "CSV_ROW_LIMIT_EXCEEDED",
      `CSV exceeds maximum of ${MAX_CSV_ROWS} rows per import.`,
    );
  }

  const rows = dataLines.map((cells) => {
    const record: Record<string, string> = {};
    headers.forEach((header, idx) => {
      record[header] = cells[idx] ?? "";
    });
    return record;
  });

  return { headers, rows };
}

function parseAmountToMinor(raw: unknown): number | null {
  if (raw === null || raw === undefined) {
    return null;
  }
  if (typeof raw === "number") {
    if (!Number.isFinite(raw) || raw < 0) {
      return Number.NaN;
    }
    return Math.round(raw * 100);
  }
  const text = String(raw).trim();
  if (!text) {
    return null;
  }
  const cleaned = text.replace(/\s+/g, "").replace(/,/g, ".");
  const parsed = Number(cleaned);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return Number.NaN;
  }
  return Math.round(parsed * 100);
}

function isPaidStatus(statusText: string | null | undefined, amountMinor: number | null): boolean {
  const normalized = (statusText ?? "").trim().toLowerCase();
  if (["won", "paid", "success", "completed", "оплачено", "оплачен"].includes(normalized)) {
    return true;
  }
  if (!normalized && amountMinor !== null && amountMinor > 0) {
    return true;
  }
  return false;
}

function readMappedField(
  rawRow: Record<string, unknown>,
  mappedKey: string | undefined,
  fallbacks: readonly string[],
): string | null {
  if (mappedKey && rawRow[mappedKey] !== undefined && rawRow[mappedKey] !== null) {
    const val = String(rawRow[mappedKey]).trim();
    if (val) return val;
  }
  for (const key of fallbacks) {
    const val = rawRow[key];
    if (val !== undefined && val !== null && String(val).trim() !== "") {
      return String(val).trim();
    }
  }
  return null;
}

export interface CsvImportSummary {
  import_job_id: string;
  status: "completed" | "failed";
  total_rows: number;
  matched_rows: number;
  created_leads: number;
  errors: Array<{ row: number; message: string }>;
}

/**
 * Executes CSV reconciliation or lead upsert, persisting an import_jobs audit record
 * and capturing csv_imported in PostHog without PII.
 */
export async function runCsvImport(params: {
  workspaceId: string;
  userId: string;
  filename: string;
  mode: "reconcile_won" | "upsert_leads";
  rows: Array<Record<string, unknown>>;
  mapping?: CsvColumnMapping;
}): Promise<CsvImportSummary> {
  const db = getDb();
  const { workspaceId, userId, filename, mode, rows, mapping } = params;

  if (rows.length > MAX_CSV_ROWS) {
    throw new AppError(
      422,
      "CSV_ROW_LIMIT_EXCEEDED",
      `CSV exceeds maximum of ${MAX_CSV_ROWS} rows per import.`,
    );
  }

  const [wonStage] = await db
    .select({ id: pipelineStages.id })
    .from(pipelineStages)
    .where(
      and(
        eq(pipelineStages.workspaceId, workspaceId),
        eq(pipelineStages.stageType, "won"),
      ),
    )
    .orderBy(asc(pipelineStages.position))
    .limit(1);

  const errors: Array<{ row: number; message: string }> = [];
  let matchedRows = 0;
  let createdLeads = 0;

  for (let idx = 0; idx < rows.length; idx += 1) {
    const rowNumber = idx + 1;
    const rawRow = rows[idx] ?? {};

    const rawPhone = readMappedField(rawRow, mapping?.phone, ["phone", "Телефон", "tel"]);
    const rawEmail = readMappedField(rawRow, mapping?.email, ["email", "Email", "E-mail"]);
    const rawName = readMappedField(rawRow, mapping?.full_name, ["full_name", "name", "ФИО"]);
    const rawTitle = readMappedField(rawRow, mapping?.title, ["title", "deal", "Сделка"]);
    const rawAmount = readMappedField(rawRow, mapping?.amount, ["amount", "sum", "Сумма"]);
    const rawStatus = readMappedField(rawRow, mapping?.status, ["status", "Статус"]);
    const rawUtmSource = readMappedField(rawRow, mapping?.utm_source, ["utm_source"]);
    const rawUtmCampaign = readMappedField(rawRow, mapping?.utm_campaign, ["utm_campaign"]);
    const rawOccurredAt = readMappedField(rawRow, mapping?.occurred_at, ["occurred_at", "date"]);

    const parsedAmount = parseAmountToMinor(rawAmount);
    if (parsedAmount !== null && Number.isNaN(parsedAmount)) {
      errors.push({ row: rowNumber, message: "Invalid or negative amount value" });
      continue;
    }

    const validated = csvRowInputSchema.safeParse({
      phone: rawPhone,
      email: rawEmail,
      full_name: rawName,
      title: rawTitle,
      amount_minor: parsedAmount,
      status: rawStatus,
      utm_source: rawUtmSource,
      utm_campaign: rawUtmCampaign,
      occurred_at: rawOccurredAt,
    });

    if (!validated.success) {
      const msg = validated.error.issues[0]?.message ?? "Invalid row data";
      errors.push({ row: rowNumber, message: msg });
      continue;
    }

    const phoneE164 = validated.data.phone ? normalizePhone(validated.data.phone) : null;
    const emailLower = validated.data.email ? normalizeEmail(validated.data.email) : null;

    const contactConds = [];
    if (phoneE164) contactConds.push(eq(contacts.phoneE164, phoneE164));
    if (emailLower) contactConds.push(eq(contacts.emailLower, emailLower));

    const [existingContact] = await db
      .select({ id: contacts.id })
      .from(contacts)
      .where(and(eq(contacts.workspaceId, workspaceId), or(...contactConds)))
      .limit(1);

    if (existingContact) {
      const [targetLead] = await db
        .select({
          id: leads.id,
          amountMinor: leads.amountMinor,
          stageType: pipelineStages.stageType,
        })
        .from(leads)
        .innerJoin(pipelineStages, eq(leads.stageId, pipelineStages.id))
        .where(and(eq(leads.workspaceId, workspaceId), eq(leads.contactId, existingContact.id)))
        .orderBy(
          asc(
            // Prefer open leads first during reconciliation
            pipelineStages.position,
          ),
          desc(leads.createdAt),
        )
        .limit(1);

      if (targetLead) {
        matchedRows += 1;
        const shouldMarkWon = isPaidStatus(validated.data.status, validated.data.amount_minor ?? null);

        if (shouldMarkWon && wonStage) {
          const closedDate =
            validated.data.occurred_at && !Number.isNaN(Date.parse(validated.data.occurred_at))
              ? new Date(validated.data.occurred_at)
              : new Date();

          await db
            .update(leads)
            .set({
              stageId: wonStage.id,
              amountMinor:
                validated.data.amount_minor !== null && validated.data.amount_minor !== undefined
                  ? validated.data.amount_minor
                  : targetLead.amountMinor,
              closedAt: closedDate,
              updatedAt: new Date(),
            })
            .where(and(eq(leads.id, targetLead.id), eq(leads.workspaceId, workspaceId)));
        }
        continue;
      }
    }

    if (mode === "upsert_leads") {
      try {
        const occurredIso =
          validated.data.occurred_at && !Number.isNaN(Date.parse(validated.data.occurred_at))
            ? new Date(validated.data.occurred_at).toISOString()
            : undefined;

        const ingested = await ingestLeadForWorkspace({
          workspaceId,
          input: {
            full_name: validated.data.full_name,
            phone: validated.data.phone,
            email: validated.data.email,
            title: validated.data.title ?? validated.data.full_name ?? "CSV Imported Lead",
            amount_minor: validated.data.amount_minor ?? 0,
            currency: "KZT",
            source_type: "csv",
            utm_source: validated.data.utm_source ?? "offline_csv",
            utm_campaign: validated.data.utm_campaign ?? null,
            occurred_at: occurredIso,
          },
          skipTelemetry: true,
        });

        createdLeads += 1;

        if (isPaidStatus(validated.data.status, validated.data.amount_minor ?? null) && wonStage) {
          await db
            .update(leads)
            .set({
              stageId: wonStage.id,
              closedAt: occurredIso ? new Date(occurredIso) : new Date(),
              updatedAt: new Date(),
            })
            .where(and(eq(leads.id, ingested.lead_id), eq(leads.workspaceId, workspaceId)));
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Failed to import lead";
        errors.push({ row: rowNumber, message: msg });
      }
    } else {
      errors.push({
        row: rowNumber,
        message: "No matching contact/lead found for reconciliation",
      });
    }
  }

  const [job] = await db
    .insert(importJobs)
    .values({
      workspaceId,
      userId,
      filename: filename.slice(0, 255),
      status: "completed",
      totalRows: rows.length,
      matchedRows,
      createdLeads,
      errors,
    })
    .returning();

  await captureTypedServerEvent(userId, PRODUCT_EVENTS.CSV_IMPORTED, {
    workspace_id: workspaceId,
    total_rows: rows.length,
    matched_rows: matchedRows,
    created_leads: createdLeads,
    error_count: errors.length,
  });

  return {
    import_job_id: job?.id ?? "",
    status: "completed",
    total_rows: rows.length,
    matched_rows: matchedRows,
    created_leads: createdLeads,
    errors,
  };
}
