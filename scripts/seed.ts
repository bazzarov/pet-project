import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "../src/db/schema.ts";

function loadEnvIfPresent(): void {
  for (const filename of [".env.local", ".env"]) {
    const filePath = path.resolve(process.cwd(), filename);
    if (fs.existsSync(filePath) && typeof process.loadEnvFile === "function") {
      process.loadEnvFile(filePath);
    }
  }
}

function hashKey(raw: string): string {
  return crypto.createHash("sha256").update(raw).digest("hex");
}

const DEFAULT_STAGES = [
  { name: "New", position: 1, stageType: "open" as const },
  { name: "Qualified", position: 2, stageType: "open" as const },
  { name: "In Progress", position: 3, stageType: "open" as const },
  { name: "Won", position: 4, stageType: "won" as const },
  { name: "Lost", position: 5, stageType: "lost" as const },
];

async function seedWorkspace(
  db: ReturnType<typeof drizzle<typeof schema>>,
  config: {
    name: string;
    slug: string;
    plan: "free" | "pro";
    monthlyLeadLimit: number;
    isDemo: boolean;
    contacts: Array<{
      fullName: string;
      phoneE164: string;
      emailLower: string;
      title: string;
      stageName: string;
      amountMinor: number;
      createdAt: Date;
      closedAt: Date | null;
      touches: Array<{
        sourceType: "webhook" | "form" | "csv" | "manual";
        utmSource: string;
        utmMedium: string;
        utmCampaign: string;
        occurredAt: Date;
      }>;
    }>;
    adSpends: Array<{
      periodMonth: string;
      utmSource: string;
      utmCampaign: string;
      spendMinor: number;
    }>;
    apiKeyLabel: string;
    apiKeySeedToken: string;
  },
) {
  let [workspace] = await db
    .select()
    .from(schema.workspaces)
    .where(eq(schema.workspaces.slug, config.slug))
    .limit(1);

  if (!workspace) {
    const inserted = await db
      .insert(schema.workspaces)
      .values({
        name: config.name,
        slug: config.slug,
        plan: config.plan,
        monthlyLeadLimit: config.monthlyLeadLimit,
        isDemo: config.isDemo,
      })
      .returning();
    workspace = inserted[0];
  }

  if (!workspace) {
    throw new Error(`Unable to create or load workspace ${config.slug}`);
  }

  const existingStages = await db
    .select()
    .from(schema.pipelineStages)
    .where(eq(schema.pipelineStages.workspaceId, workspace.id));

  const stages =
    existingStages.length > 0
      ? existingStages
      : await db
          .insert(schema.pipelineStages)
          .values(
            DEFAULT_STAGES.map((stage) => ({
              workspaceId: workspace.id,
              name: stage.name,
              position: stage.position,
              stageType: stage.stageType,
            })),
          )
          .returning();

  const stageByName = new Map(stages.map((s) => [s.name, s.id]));

  const existingLeads = await db
    .select({ id: schema.leads.id })
    .from(schema.leads)
    .where(eq(schema.leads.workspaceId, workspace.id))
    .limit(1);

  if (existingLeads.length === 0) {
    for (const item of config.contacts) {
      const [contact] = await db
        .insert(schema.contacts)
        .values({
          workspaceId: workspace.id,
          fullName: item.fullName,
          phoneE164: item.phoneE164,
          emailLower: item.emailLower,
        })
        .onConflictDoNothing()
        .returning();

      const resolvedContact =
        contact ??
        (
          await db
            .select()
            .from(schema.contacts)
            .where(
              and(
                eq(schema.contacts.workspaceId, workspace.id),
                eq(schema.contacts.phoneE164, item.phoneE164),
              ),
            )
            .limit(1)
        )[0];

      if (!resolvedContact) continue;

      const stageId = stageByName.get(item.stageName) ?? stages[0]!.id;
      const [lead] = await db
        .insert(schema.leads)
        .values({
          workspaceId: workspace.id,
          contactId: resolvedContact.id,
          stageId,
          title: item.title,
          amountMinor: item.amountMinor,
          currency: "KZT",
          closedAt: item.closedAt,
          createdAt: item.createdAt,
          updatedAt: item.closedAt ?? item.createdAt,
        })
        .returning();

      if (!lead) continue;

      await db.insert(schema.touchpoints).values(
        item.touches.map((t) => ({
          workspaceId: workspace.id,
          leadId: lead.id,
          sourceType: t.sourceType,
          utmSource: t.utmSource,
          utmMedium: t.utmMedium,
          utmCampaign: t.utmCampaign,
          occurredAt: t.occurredAt,
        })),
      );
    }
  }

  for (const spend of config.adSpends) {
    await db
      .insert(schema.adSpends)
      .values({
        workspaceId: workspace.id,
        periodMonth: spend.periodMonth,
        utmSource: spend.utmSource,
        utmCampaign: spend.utmCampaign,
        spendMinor: spend.spendMinor,
        currency: "KZT",
      })
      .onConflictDoNothing();
  }

  const keyHash = hashKey(config.apiKeySeedToken);
  await db
    .insert(schema.apiKeys)
    .values({
      workspaceId: workspace.id,
      name: config.apiKeyLabel,
      keyPrefix: config.apiKeySeedToken.slice(0, 12),
      keyHash,
    })
    .onConflictDoNothing();

  console.log(`Seeded workspace "${workspace.name}" (${workspace.id})`);
}

async function main() {
  loadEnvIfPresent();

  const databaseUrl = process.env.DIRECT_URL ?? process.env.DATABASE_URL;
  if (!databaseUrl) {
    console.error("DATABASE_URL or DIRECT_URL is required to run scripts/seed.ts");
    process.exit(1);
  }

  const client = postgres(databaseUrl, { prepare: false });
  const db = drizzle(client, { schema });

  try {
    await seedWorkspace(db, {
      name: "MedClinic Almaty (Demo)",
      slug: "demo-medclinic-almaty",
      plan: "pro",
      monthlyLeadLimit: 2000,
      isDemo: true,
      apiKeyLabel: "Seeded Tilda Form",
      apiKeySeedToken: "lp_live_seed_demo_medclinic_2026",
      contacts: [
        {
          fullName: "Aigerim Suleimenova",
          phoneE164: "+77015551101",
          emailLower: "aigerim.s@example.kz",
          title: "Dental Implant Consultation",
          stageName: "Won",
          amountMinor: 42000000,
          createdAt: new Date("2026-12-03T10:15:00Z"),
          closedAt: new Date("2026-12-08T14:30:00Z"),
          touches: [
            {
              sourceType: "webhook",
              utmSource: "instagram",
              utmMedium: "cpc",
              utmCampaign: "almaty_dental_dec",
              occurredAt: new Date("2026-12-03T10:15:00Z"),
            },
            {
              sourceType: "webhook",
              utmSource: "google_ads",
              utmMedium: "search",
              utmCampaign: "implants_brand",
              occurredAt: new Date("2026-12-06T09:20:00Z"),
            },
          ],
        },
        {
          fullName: "Nurlan Bekov",
          phoneE164: "+77025551102",
          emailLower: "nurlan.b@example.kz",
          title: "Orthodontic Aligners Plan",
          stageName: "Won",
          amountMinor: 65000000,
          createdAt: new Date("2026-12-05T11:40:00Z"),
          closedAt: new Date("2026-12-12T16:00:00Z"),
          touches: [
            {
              sourceType: "webhook",
              utmSource: "tiktok",
              utmMedium: "video",
              utmCampaign: "smile_makeover_dec",
              occurredAt: new Date("2026-12-05T11:40:00Z"),
            },
            {
              sourceType: "csv",
              utmSource: "instagram",
              utmMedium: "retargeting",
              utmCampaign: "almaty_dental_dec",
              occurredAt: new Date("2026-12-11T13:10:00Z"),
            },
          ],
        },
        {
          fullName: "Madina Kassenova",
          phoneE164: "+77775551103",
          emailLower: "madina.k@example.kz",
          title: "Annual Checkup & Hygiene",
          stageName: "Won",
          amountMinor: 12000000,
          createdAt: new Date("2026-11-18T08:00:00Z"),
          closedAt: new Date("2026-11-22T12:00:00Z"),
          touches: [
            {
              sourceType: "form",
              utmSource: "2gis",
              utmMedium: "listing",
              utmCampaign: "maps_almaty",
              occurredAt: new Date("2026-11-18T08:00:00Z"),
            },
          ],
        },
        {
          fullName: "Timur Akhmetov",
          phoneE164: "+77055551104",
          emailLower: "timur.a@example.kz",
          title: "Veneers 4-Unit Package",
          stageName: "In Progress",
          amountMinor: 48000000,
          createdAt: new Date("2026-12-14T15:25:00Z"),
          closedAt: null,
          touches: [
            {
              sourceType: "webhook",
              utmSource: "google_ads",
              utmMedium: "search",
              utmCampaign: "implants_brand",
              occurredAt: new Date("2026-12-14T15:25:00Z"),
            },
          ],
        },
        {
          fullName: "Dana Tulegenova",
          phoneE164: "+77075551105",
          emailLower: "dana.t@example.kz",
          title: "Pediatric Dentistry Visit",
          stageName: "Qualified",
          amountMinor: 8500000,
          createdAt: new Date("2026-12-17T09:45:00Z"),
          closedAt: null,
          touches: [
            {
              sourceType: "webhook",
              utmSource: "instagram",
              utmMedium: "cpc",
              utmCampaign: "almaty_dental_dec",
              occurredAt: new Date("2026-12-17T09:45:00Z"),
            },
          ],
        },
        {
          fullName: "Arman Serikov",
          phoneE164: "+77085551106",
          emailLower: "arman.s@example.kz",
          title: "Whitening Promo Inquiry",
          stageName: "New",
          amountMinor: 6000000,
          createdAt: new Date("2026-12-20T17:10:00Z"),
          closedAt: null,
          touches: [
            {
              sourceType: "webhook",
              utmSource: "tiktok",
              utmMedium: "video",
              utmCampaign: "smile_makeover_dec",
              occurredAt: new Date("2026-12-20T17:10:00Z"),
            },
          ],
        },
      ],
      adSpends: [
        {
          periodMonth: "2026-12-01",
          utmSource: "instagram",
          utmCampaign: "almaty_dental_dec",
          spendMinor: 14000000,
        },
        {
          periodMonth: "2026-12-01",
          utmSource: "google_ads",
          utmCampaign: "implants_brand",
          spendMinor: 11000000,
        },
        {
          periodMonth: "2026-12-01",
          utmSource: "tiktok",
          utmCampaign: "smile_makeover_dec",
          spendMinor: 8500000,
        },
        {
          periodMonth: "2026-11-01",
          utmSource: "2gis",
          utmCampaign: "maps_almaty",
          spendMinor: 4500000,
        },
      ],
    });

    await seedWorkspace(db, {
      name: "AutoService Astana",
      slug: "autoservice-astana",
      plan: "free",
      monthlyLeadLimit: 200,
      isDemo: false,
      apiKeyLabel: "Astana Landing Webhook",
      apiKeySeedToken: "lp_live_seed_autoservice_2026",
      contacts: [
        {
          fullName: "Serik Nurgaliyev",
          phoneE164: "+77014442211",
          emailLower: "serik.n@example.kz",
          title: "Transmission Diagnostics & Service",
          stageName: "Won",
          amountMinor: 19500000,
          createdAt: new Date("2026-12-10T10:00:00Z"),
          closedAt: new Date("2026-12-11T17:00:00Z"),
          touches: [
            {
              sourceType: "webhook",
              utmSource: "2gis",
              utmMedium: "maps",
              utmCampaign: "astana_service_dec",
              occurredAt: new Date("2026-12-10T10:00:00Z"),
            },
          ],
        },
        {
          fullName: "Askar Tastanov",
          phoneE164: "+77024442212",
          emailLower: "askar.t@example.kz",
          title: "Winter Tire & Alignment Package",
          stageName: "In Progress",
          amountMinor: 7200000,
          createdAt: new Date("2026-12-19T12:20:00Z"),
          closedAt: null,
          touches: [
            {
              sourceType: "webhook",
              utmSource: "instagram",
              utmMedium: "cpc",
              utmCampaign: "winter_service_astana",
              occurredAt: new Date("2026-12-19T12:20:00Z"),
            },
          ],
        },
      ],
      adSpends: [
        {
          periodMonth: "2026-12-01",
          utmSource: "2gis",
          utmCampaign: "astana_service_dec",
          spendMinor: 5000000,
        },
        {
          periodMonth: "2026-12-01",
          utmSource: "instagram",
          utmCampaign: "winter_service_astana",
          spendMinor: 6000000,
        },
      ],
    });

    console.log("Seed completed successfully.");
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  console.error("Seed failed:", error);
  process.exit(1);
});
