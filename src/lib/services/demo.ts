import crypto from "node:crypto";
import { eq } from "drizzle-orm";
import {
  adSpends,
  apiKeys,
  contacts,
  getDb,
  importJobs,
  leads,
  pipelineStages,
  touchpoints,
  workspaces,
} from "@/db";
import { hashApiKey, isValidUuid } from "@/lib/api/auth";

export const DEFAULT_PIPELINE_STAGES = [
  { name: "New", position: 1, stageType: "open" as const },
  { name: "Qualified", position: 2, stageType: "open" as const },
  { name: "In Progress", position: 3, stageType: "open" as const },
  { name: "Won", position: 4, stageType: "won" as const },
  { name: "Lost", position: 5, stageType: "lost" as const },
];

/**
 * Populates a demo workspace with realistic multi-month leads, multi-touch journeys,
 * ad spends, an API key hash, and a completed reconciliation import job.
 */
export async function seedDemoWorkspaceContents(workspaceId: string): Promise<void> {
  const db = getDb();

  const existingStages = await db
    .select()
    .from(pipelineStages)
    .where(eq(pipelineStages.workspaceId, workspaceId));

  const stages =
    existingStages.length > 0
      ? existingStages
      : await db
          .insert(pipelineStages)
          .values(
            DEFAULT_PIPELINE_STAGES.map((stage) => ({
              workspaceId,
              name: stage.name,
              position: stage.position,
              stageType: stage.stageType,
            })),
          )
          .returning();

  const stageByName = new Map(stages.map((s) => [s.name, s.id]));
  const newStageId = stageByName.get("New") ?? stages[0]!.id;
  const qualifiedStageId = stageByName.get("Qualified") ?? stages[0]!.id;
  const inProgressStageId = stageByName.get("In Progress") ?? stages[0]!.id;
  const wonStageId = stageByName.get("Won") ?? stages[0]!.id;
  const lostStageId = stageByName.get("Lost") ?? stages[0]!.id;

  const existingLeads = await db
    .select({ id: leads.id })
    .from(leads)
    .where(eq(leads.workspaceId, workspaceId))
    .limit(1);

  if (existingLeads.length > 0) {
    return;
  }

  const demoContacts = [
    {
      fullName: "Aigerim Suleimenova",
      phoneE164: "+77015551101",
      emailLower: "aigerim.s@example.kz",
      title: "Dental Implant Consultation",
      stageId: wonStageId,
      amountMinor: 42000000,
      createdAt: new Date("2026-12-03T10:15:00Z"),
      closedAt: new Date("2026-12-08T14:30:00Z"),
      touches: [
        {
          sourceType: "webhook" as const,
          utmSource: "instagram",
          utmMedium: "cpc",
          utmCampaign: "almaty_dental_dec",
          occurredAt: new Date("2026-12-03T10:15:00Z"),
        },
        {
          sourceType: "webhook" as const,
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
      stageId: wonStageId,
      amountMinor: 65000000,
      createdAt: new Date("2026-12-05T11:40:00Z"),
      closedAt: new Date("2026-12-12T16:00:00Z"),
      touches: [
        {
          sourceType: "webhook" as const,
          utmSource: "tiktok",
          utmMedium: "video",
          utmCampaign: "smile_makeover_dec",
          occurredAt: new Date("2026-12-05T11:40:00Z"),
        },
        {
          sourceType: "csv" as const,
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
      stageId: wonStageId,
      amountMinor: 12000000,
      createdAt: new Date("2026-11-18T08:00:00Z"),
      closedAt: new Date("2026-11-22T12:00:00Z"),
      touches: [
        {
          sourceType: "form" as const,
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
      stageId: inProgressStageId,
      amountMinor: 48000000,
      createdAt: new Date("2026-12-14T15:25:00Z"),
      closedAt: null,
      touches: [
        {
          sourceType: "webhook" as const,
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
      stageId: qualifiedStageId,
      amountMinor: 8500000,
      createdAt: new Date("2026-12-17T09:45:00Z"),
      closedAt: null,
      touches: [
        {
          sourceType: "webhook" as const,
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
      stageId: newStageId,
      amountMinor: 6000000,
      createdAt: new Date("2026-12-20T17:10:00Z"),
      closedAt: null,
      touches: [
        {
          sourceType: "webhook" as const,
          utmSource: "tiktok",
          utmMedium: "video",
          utmCampaign: "smile_makeover_dec",
          occurredAt: new Date("2026-12-20T17:10:00Z"),
        },
      ],
    },
    {
      fullName: "Saule Omarova",
      phoneE164: "+77475551107",
      emailLower: "saule.o@example.kz",
      title: "Emergency Root Canal",
      stageId: lostStageId,
      amountMinor: 9500000,
      createdAt: new Date("2026-11-10T14:00:00Z"),
      closedAt: new Date("2026-11-13T18:00:00Z"),
      touches: [
        {
          sourceType: "webhook" as const,
          utmSource: "google_ads",
          utmMedium: "search",
          utmCampaign: "urgent_care_nov",
          occurredAt: new Date("2026-11-10T14:00:00Z"),
        },
      ],
    },
    {
      fullName: "Yerlan Zhaksylykov",
      phoneE164: "+77015551108",
      emailLower: "yerlan.z@example.kz",
      title: "Full Diagnostics & CT Scan",
      stageId: wonStageId,
      amountMinor: 18500000,
      createdAt: new Date("2026-10-21T12:30:00Z"),
      closedAt: new Date("2026-10-25T15:10:00Z"),
      touches: [
        {
          sourceType: "webhook" as const,
          utmSource: "instagram",
          utmMedium: "cpc",
          utmCampaign: "autumn_checkup_oct",
          occurredAt: new Date("2026-10-21T12:30:00Z"),
        },
      ],
    },
  ];

  for (const item of demoContacts) {
    const [contact] = await db
      .insert(contacts)
      .values({
        workspaceId,
        fullName: item.fullName,
        phoneE164: item.phoneE164,
        emailLower: item.emailLower,
      })
      .returning();

    if (!contact) continue;

    const [lead] = await db
      .insert(leads)
      .values({
        workspaceId,
        contactId: contact.id,
        stageId: item.stageId,
        title: item.title,
        amountMinor: item.amountMinor,
        currency: "KZT",
        closedAt: item.closedAt,
        createdAt: item.createdAt,
        updatedAt: item.closedAt ?? item.createdAt,
      })
      .returning();

    if (!lead) continue;

    await db.insert(touchpoints).values(
      item.touches.map((t) => ({
        workspaceId,
        leadId: lead.id,
        sourceType: t.sourceType,
        utmSource: t.utmSource,
        utmMedium: t.utmMedium,
        utmCampaign: t.utmCampaign,
        occurredAt: t.occurredAt,
      })),
    );
  }

  await db
    .insert(adSpends)
    .values([
      {
        workspaceId,
        periodMonth: "2026-12-01",
        utmSource: "instagram",
        utmCampaign: "almaty_dental_dec",
        spendMinor: 14000000,
        currency: "KZT",
      },
      {
        workspaceId,
        periodMonth: "2026-12-01",
        utmSource: "google_ads",
        utmCampaign: "implants_brand",
        spendMinor: 11000000,
        currency: "KZT",
      },
      {
        workspaceId,
        periodMonth: "2026-12-01",
        utmSource: "tiktok",
        utmCampaign: "smile_makeover_dec",
        spendMinor: 8500000,
        currency: "KZT",
      },
      {
        workspaceId,
        periodMonth: "2026-11-01",
        utmSource: "2gis",
        utmCampaign: "maps_almaty",
        spendMinor: 4500000,
        currency: "KZT",
      },
      {
        workspaceId,
        periodMonth: "2026-10-01",
        utmSource: "instagram",
        utmCampaign: "autumn_checkup_oct",
        spendMinor: 7500000,
        currency: "KZT",
      },
    ])
    .onConflictDoNothing();

  const demoRawKey = `lp_live_demo_${crypto.randomBytes(12).toString("hex")}`;
  await db
    .insert(apiKeys)
    .values({
      workspaceId,
      name: "Landing Form (Demo)",
      keyPrefix: demoRawKey.slice(0, 12),
      keyHash: hashApiKey(demoRawKey),
    })
    .onConflictDoNothing();

  await db.insert(importJobs).values({
    workspaceId,
    userId: crypto.randomUUID(),
    filename: "pos_payments_dec_2026.csv",
    status: "completed",
    totalRows: 18,
    matchedRows: 16,
    createdLeads: 2,
    errors: [{ row: 11, message: "Missing valid phone or email" }],
  });
}

/**
 * Ensures an isolated demo workspace exists for a visitor session.
 * Never touches real (non-demo) workspaces.
 */
export async function getOrCreateIsolatedDemoWorkspace(
  existingDemoWorkspaceId?: string,
): Promise<{ workspaceId: string; slug: string }> {
  const db = getDb();

  if (existingDemoWorkspaceId && isValidUuid(existingDemoWorkspaceId)) {
    const [existing] = await db
      .select({ id: workspaces.id, slug: workspaces.slug, isDemo: workspaces.isDemo })
      .from(workspaces)
      .where(eq(workspaces.id, existingDemoWorkspaceId))
      .limit(1);

    if (existing && existing.isDemo) {
      await seedDemoWorkspaceContents(existing.id);
      return { workspaceId: existing.id, slug: existing.slug };
    }
  }

  const suffix = crypto.randomBytes(4).toString("hex");
  const slug = `demo-medclinic-${suffix}`;

  const [created] = await db
    .insert(workspaces)
    .values({
      name: "MedClinic Almaty (Live Demo)",
      slug,
      plan: "pro",
      monthlyLeadLimit: 2000,
      isDemo: true,
    })
    .returning({ id: workspaces.id, slug: workspaces.slug });

  if (!created) {
    throw new Error("Failed to provision demo workspace");
  }

  await seedDemoWorkspaceContents(created.id);

  return { workspaceId: created.id, slug: created.slug };
}
