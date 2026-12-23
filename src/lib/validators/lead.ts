import { z } from "zod";

export const listLeadsQuerySchema = z.object({
  stage_id: z.string().uuid().optional(),
  utm_source: z.string().trim().min(1).max(120).optional(),
  q: z.string().trim().max(120).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  format: z.enum(["json", "csv"]).optional().default("json"),
});

export const updateLeadSchema = z
  .object({
    stage_id: z.string().uuid().optional(),
    amount_minor: z.coerce.number().int().min(0).optional(),
    title: z.string().trim().min(1).max(200).optional(),
    assigned_to: z.string().uuid().nullable().optional(),
  })
  .refine(
    (value) =>
      value.stage_id !== undefined ||
      value.amount_minor !== undefined ||
      value.title !== undefined ||
      value.assigned_to !== undefined,
    {
      message: "At least one field must be provided for update.",
    },
  );

export type ListLeadsQuery = z.infer<typeof listLeadsQuerySchema>;
export type UpdateLeadInput = z.infer<typeof updateLeadSchema>;
