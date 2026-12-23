import { desc, eq } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";
import { getDb, importJobs } from "@/db";
import { requireWorkspaceAccess } from "@/lib/api/auth";
import { AppError, handleApiError } from "@/lib/api/errors";
import { MAX_CSV_BYTES, parseCsvText, runCsvImport } from "@/lib/services/csv";
import {
  csvColumnMappingSchema,
  csvImportJsonRequestSchema,
  type CsvColumnMapping,
} from "@/lib/validators/import";

interface RouteContext {
  params: Promise<{ workspaceId: string }>;
}

export async function GET(_request: NextRequest, context: RouteContext) {
  try {
    const { workspaceId } = await context.params;
    await requireWorkspaceAccess(workspaceId);
    const db = getDb();

    const jobs = await db
      .select()
      .from(importJobs)
      .where(eq(importJobs.workspaceId, workspaceId))
      .orderBy(desc(importJobs.createdAt))
      .limit(20);

    return NextResponse.json({ import_jobs: jobs });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: NextRequest, context: RouteContext) {
  try {
    const { workspaceId } = await context.params;
    const access = await requireWorkspaceAccess(workspaceId, ["owner", "admin"]);
    const contentType = request.headers.get("content-type") ?? "";

    let filename = "import.csv";
    let mode: "reconcile_won" | "upsert_leads" = "reconcile_won";
    let rows: Array<Record<string, unknown>> = [];
    let mapping: CsvColumnMapping | undefined;

    if (contentType.includes("multipart/form-data")) {
      const formData = await request.formData();
      const file = formData.get("file");
      const rawMode = formData.get("mode");
      const rawMapping = formData.get("mapping");

      if (rawMode === "reconcile_won" || rawMode === "upsert_leads") {
        mode = rawMode;
      }

      if (typeof rawMapping === "string" && rawMapping.trim()) {
        mapping = csvColumnMappingSchema.parse(JSON.parse(rawMapping));
      }

      if (!(file instanceof File)) {
        throw new AppError(422, "MISSING_CSV_FILE", "Multipart upload must include a CSV file.");
      }

      if (file.size > MAX_CSV_BYTES) {
        throw new AppError(413, "FILE_TOO_LARGE", "CSV file exceeds 5 MB limit.");
      }

      filename = file.name || filename;
      const csvText = await file.text();
      const parsed = parseCsvText(csvText);
      rows = parsed.rows;
    } else {
      const body = await request.json();
      const parsedReq = csvImportJsonRequestSchema.parse(body);
      filename = parsedReq.filename;
      mode = parsedReq.mode;
      mapping = parsedReq.mapping;

      if (parsedReq.rows) {
        rows = parsedReq.rows;
      } else if (parsedReq.csv_text) {
        if (Buffer.byteLength(parsedReq.csv_text, "utf8") > MAX_CSV_BYTES) {
          throw new AppError(413, "FILE_TOO_LARGE", "CSV payload exceeds 5 MB limit.");
        }
        rows = parseCsvText(parsedReq.csv_text).rows;
      } else {
        throw new AppError(422, "EMPTY_IMPORT", "Provide either csv_text or rows.");
      }
    }

    const summary = await runCsvImport({
      workspaceId,
      userId: access.userId,
      filename,
      mode,
      rows,
      mapping,
    });

    return NextResponse.json(summary, { status: 200 });
  } catch (error) {
    return handleApiError(error);
  }
}
