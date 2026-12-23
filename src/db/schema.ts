import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

export const workspacePlanEnum = pgEnum("workspace_plan", ["free", "pro"]);
export const workspaceRoleEnum = pgEnum("workspace_role", ["owner", "admin", "member"]);
export const stageTypeEnum = pgEnum("stage_type", ["open", "won", "lost"]);
export const touchpointSourceEnum = pgEnum("touchpoint_source", [
  "webhook",
  "form",
  "csv",
  "manual",
]);
export const importStatusEnum = pgEnum("import_status", [
  "pending",
  "processing",
  "completed",
  "failed",
]);

export const workspaces = pgTable(
  "workspaces",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    plan: workspacePlanEnum("plan").default("free").notNull(),
    monthlyLeadLimit: integer("monthly_lead_limit").default(200).notNull(),
    isDemo: boolean("is_demo").default(false).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("workspaces_slug_idx").on(table.slug),
    index("workspaces_is_demo_idx").on(table.isDemo),
  ],
);

export const workspaceMembers = pgTable(
  "workspace_members",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    userId: uuid("user_id").notNull(),
    role: workspaceRoleEnum("role").default("member").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("workspace_members_workspace_user_idx").on(table.workspaceId, table.userId),
    index("workspace_members_user_idx").on(table.userId),
  ],
);

export const apiKeys = pgTable(
  "api_keys",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    keyPrefix: text("key_prefix").notNull(),
    keyHash: text("key_hash").notNull(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("api_keys_key_hash_idx").on(table.keyHash),
    index("api_keys_workspace_idx").on(table.workspaceId),
  ],
);

export const pipelineStages = pgTable(
  "pipeline_stages",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    position: integer("position").notNull(),
    stageType: stageTypeEnum("stage_type").default("open").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("pipeline_stages_workspace_pos_idx").on(table.workspaceId, table.position)],
);

export const contacts = pgTable(
  "contacts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    fullName: text("full_name"),
    phoneE164: text("phone_e164"),
    emailLower: text("email_lower"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("contacts_workspace_phone_idx")
      .on(table.workspaceId, table.phoneE164)
      .where(sql`${table.phoneE164} IS NOT NULL`),
    uniqueIndex("contacts_workspace_email_idx")
      .on(table.workspaceId, table.emailLower)
      .where(sql`${table.emailLower} IS NOT NULL`),
    index("contacts_workspace_idx").on(table.workspaceId),
  ],
);

export const leads = pgTable(
  "leads",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    contactId: uuid("contact_id")
      .notNull()
      .references(() => contacts.id, { onDelete: "cascade" }),
    stageId: uuid("stage_id")
      .notNull()
      .references(() => pipelineStages.id, { onDelete: "restrict" }),
    assignedTo: uuid("assigned_to"),
    title: text("title").notNull(),
    // Store monetary values in minor currency units (e.g., tiyn/cents) to avoid floating-point drift.
    amountMinor: bigint("amount_minor", { mode: "number" }).default(0).notNull(),
    currency: text("currency").default("KZT").notNull(),
    idempotencyKey: text("idempotency_key"),
    closedAt: timestamp("closed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("leads_workspace_idempotency_idx")
      .on(table.workspaceId, table.idempotencyKey)
      .where(sql`${table.idempotencyKey} IS NOT NULL`),
    index("leads_workspace_stage_idx").on(table.workspaceId, table.stageId),
    index("leads_workspace_created_idx").on(table.workspaceId, table.createdAt),
    index("leads_workspace_closed_idx")
      .on(table.workspaceId, table.closedAt)
      .where(sql`${table.closedAt} IS NOT NULL`),
  ],
);

export const touchpoints = pgTable(
  "touchpoints",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    leadId: uuid("lead_id")
      .notNull()
      .references(() => leads.id, { onDelete: "cascade" }),
    sourceType: touchpointSourceEnum("source_type").notNull(),
    utmSource: text("utm_source"),
    utmMedium: text("utm_medium"),
    utmCampaign: text("utm_campaign"),
    utmContent: text("utm_content"),
    utmTerm: text("utm_term"),
    referrer: text("referrer"),
    rawPayload: jsonb("raw_payload").$type<Record<string, unknown>>(),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("touchpoints_lead_occurred_idx").on(table.leadId, table.occurredAt),
    index("touchpoints_workspace_utm_idx").on(table.workspaceId, table.utmSource, table.utmCampaign),
  ],
);

export const adSpends = pgTable(
  "ad_spends",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    periodMonth: text("period_month").notNull(),
    utmSource: text("utm_source").notNull(),
    utmCampaign: text("utm_campaign").default("").notNull(),
    spendMinor: bigint("spend_minor", { mode: "number" }).notNull(),
    currency: text("currency").default("KZT").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("ad_spends_workspace_period_utm_idx").on(
      table.workspaceId,
      table.periodMonth,
      table.utmSource,
      table.utmCampaign,
    ),
  ],
);

export const importJobs = pgTable(
  "import_jobs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    userId: uuid("user_id").notNull(),
    filename: text("filename").notNull(),
    status: importStatusEnum("status").default("pending").notNull(),
    totalRows: integer("total_rows").default(0).notNull(),
    matchedRows: integer("matched_rows").default(0).notNull(),
    createdLeads: integer("created_leads").default(0).notNull(),
    errors: jsonb("errors").$type<Array<{ row: number; message: string }>>().default([]).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("import_jobs_workspace_idx").on(table.workspaceId, table.createdAt)],
);
