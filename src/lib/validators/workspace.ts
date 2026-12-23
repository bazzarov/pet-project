import { z } from "zod";

export const createWorkspaceSchema = z.object({
  name: z.string().trim().min(2, "Workspace name must be at least 2 characters").max(80),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .min(2)
    .max(48)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Slug may only contain lowercase letters, numbers, and hyphens"),
});

export const createApiKeySchema = z.object({
  name: z.string().trim().min(2, "Key name must be at least 2 characters").max(80),
});

export type CreateWorkspaceInput = z.infer<typeof createWorkspaceSchema>;
export type CreateApiKeyInput = z.infer<typeof createApiKeySchema>;
