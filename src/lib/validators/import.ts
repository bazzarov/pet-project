import { z } from "zod";
import { normalizeEmail, normalizePhone } from "@/lib/phone";

export const csvColumnMappingSchema = z.object({
  phone: z.string().optional(),
  email: z.string().optional(),
  full_name: z.string().optional(),
  title: z.string().optional(),
  amount: z.string().optional(),
  status: z.string().optional(),
  utm_source: z.string().optional(),
  utm_campaign: z.string().optional(),
  occurred_at: z.string().optional(),
});

export const csvRowInputSchema = z
  .object({
    phone: z.string().trim().optional().nullable(),
    email: z.string().trim().optional().nullable(),
    full_name: z.string().trim().max(160).optional().nullable(),
    title: z.string().trim().max(200).optional().nullable(),
    amount_minor: z.number().int().min(0).optional().nullable(),
    status: z.string().trim().max(40).optional().nullable(),
    utm_source: z.string().trim().max(120).optional().nullable(),
    utm_campaign: z.string().trim().max(160).optional().nullable(),
    occurred_at: z.string().optional().nullable(),
  })
  .superRefine((row, ctx) => {
    const phone = row.phone ? normalizePhone(row.phone) : null;
    const email = row.email ? normalizeEmail(row.email) : null;
    if (!phone && !email) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Missing valid phone or email",
      });
    }
  });

export const csvImportJsonRequestSchema = z.object({
  filename: z.string().trim().min(1).max(255).default("import.csv"),
  mode: z.enum(["reconcile_won", "upsert_leads"]).default("reconcile_won"),
  csv_text: z.string().min(1).optional(),
  mapping: csvColumnMappingSchema.optional(),
  rows: z.array(z.record(z.string(), z.unknown())).max(5000).optional(),
});

export type CsvColumnMapping = z.infer<typeof csvColumnMappingSchema>;
export type CsvImportJsonRequest = z.infer<typeof csvImportJsonRequestSchema>;
