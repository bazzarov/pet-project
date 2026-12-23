import { z } from "zod";

export const adSpendUpsertSchema = z.object({
  period_month: z
    .string()
    .regex(/^\d{4}-\d{2}-01$/, "period_month must use YYYY-MM-01 format"),
  utm_source: z.string().trim().min(1).max(120),
  utm_campaign: z.string().trim().max(160).optional().default(""),
  spend_minor: z.coerce.number().int().min(0),
  currency: z.string().trim().toUpperCase().length(3).optional().default("KZT"),
});

function isValidCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

export const analyticsQuerySchema = z.object({
  attribution: z.enum(["first", "last"]).default("first"),
  from: z
    .string()
    .refine(isValidCalendarDate, "from must be a valid YYYY-MM-DD date")
    .optional(),
  to: z
    .string()
    .refine(isValidCalendarDate, "to must be a valid YYYY-MM-DD date")
    .optional(),
});

export type AdSpendUpsertInput = z.infer<typeof adSpendUpsertSchema>;
export type AnalyticsQuery = z.infer<typeof analyticsQuerySchema>;
