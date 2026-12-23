import { z } from "zod";
import { normalizeEmail, normalizePhone } from "@/lib/phone";

export const ingestLeadSchema = z
  .object({
    full_name: z.string().trim().max(160).optional().nullable(),
    phone: z.string().trim().max(40).optional().nullable(),
    email: z.string().trim().max(160).optional().nullable(),
    title: z.string().trim().max(200).optional().nullable(),
    amount_minor: z.coerce.number().int().min(0).optional().default(0),
    currency: z
      .string()
      .trim()
      .toUpperCase()
      .length(3)
      .optional()
      .default("KZT"),
    source_type: z
      .enum(["webhook", "form", "csv", "manual"])
      .optional()
      .default("webhook"),
    utm_source: z.string().trim().max(120).optional().nullable(),
    utm_medium: z.string().trim().max(120).optional().nullable(),
    utm_campaign: z.string().trim().max(160).optional().nullable(),
    utm_content: z.string().trim().max(160).optional().nullable(),
    utm_term: z.string().trim().max(160).optional().nullable(),
    referrer: z.string().trim().max(500).optional().nullable(),
    idempotency_key: z.string().trim().min(1).max(200).optional().nullable(),
    occurred_at: z.string().datetime({ offset: true }).optional().nullable(),
  })
  .superRefine((data, ctx) => {
    const normalizedPhone = data.phone ? normalizePhone(data.phone) : null;
    const normalizedEmail = data.email ? normalizeEmail(data.email) : null;

    if (!normalizedPhone && !normalizedEmail) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["phone"],
        message: "MISSING_CONTACT_IDENTIFIER",
      });
    }
  });

export type IngestLeadInput = z.infer<typeof ingestLeadSchema>;
