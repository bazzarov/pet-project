import { and, asc, desc, eq, gte, lt, or, sql } from "drizzle-orm";
import {
  contacts,
  getDb,
  leads,
  pipelineStages,
  touchpoints,
  workspaces,
} from "@/db";
import { PRODUCT_EVENTS, captureTypedServerEvent } from "@/lib/analytics/events";
import { AppError } from "@/lib/api/errors";
import { normalizeEmail, normalizePhone } from "@/lib/phone";
import type { IngestLeadInput } from "@/lib/validators/ingest";

export interface IngestLeadResult {
  lead_id: string;
  contact_id: string;
  touchpoint_id: string;
  deduplicated_contact: boolean;
  idempotent_replay: boolean;
}

/**
 * Ingests a lead + contact + immutable touchpoint inside a single PostgreSQL transaction.
 * Enforces idempotency, monthly workspace quota, E.164/email deduplication, and PostHog tracking without PII.
 */
export async function ingestLeadForWorkspace(params: {
  workspaceId: string;
  input: IngestLeadInput;
  rawPayload?: Record<string, unknown>;
  skipTelemetry?: boolean;
}): Promise<IngestLeadResult> {
  const db = getDb();
  const { workspaceId, input } = params;

  const phoneE164 = input.phone ? normalizePhone(input.phone) : null;
  const emailLower = input.email ? normalizeEmail(input.email) : null;

  if (!phoneE164 && !emailLower) {
    throw new AppError(
      422,
      "MISSING_CONTACT_IDENTIFIER",
      "At least one valid phone number or email address is required.",
    );
  }

  const occurredAt = input.occurred_at ? new Date(input.occurred_at) : new Date();
  const idempotencyKey = input.idempotency_key?.trim() || null;

  const txResult = await db.transaction(async (tx) => {
    const [workspace] = await tx
      .select({
        id: workspaces.id,
        monthlyLeadLimit: workspaces.monthlyLeadLimit,
      })
      .from(workspaces)
      .where(eq(workspaces.id, workspaceId))
      .limit(1);

    if (!workspace) {
      throw new AppError(404, "WORKSPACE_NOT_FOUND", "Workspace not found.");
    }

    // 1. Idempotent replay check on leads.idempotency_key or touchpoints.raw_payload._idempotency_key
    if (idempotencyKey) {
      const [existingLead] = await tx
        .select({
          id: leads.id,
          contactId: leads.contactId,
        })
        .from(leads)
        .where(
          and(
            eq(leads.workspaceId, workspaceId),
            eq(leads.idempotencyKey, idempotencyKey),
          ),
        )
        .limit(1);

      if (existingLead) {
        const [latestTouchpoint] = await tx
          .select({ id: touchpoints.id })
          .from(touchpoints)
          .where(eq(touchpoints.leadId, existingLead.id))
          .orderBy(desc(touchpoints.occurredAt))
          .limit(1);

        return {
          result: {
            lead_id: existingLead.id,
            contact_id: existingLead.contactId,
            touchpoint_id: latestTouchpoint?.id ?? existingLead.id,
            deduplicated_contact: true,
            idempotent_replay: true,
          },
          isNewContact: false,
        };
      }

      const [existingTouchpoint] = await tx
        .select({
          id: touchpoints.id,
          leadId: touchpoints.leadId,
        })
        .from(touchpoints)
        .where(
          and(
            eq(touchpoints.workspaceId, workspaceId),
            sql`${touchpoints.rawPayload}->>'_idempotency_key' = ${idempotencyKey}`,
          ),
        )
        .limit(1);

      if (existingTouchpoint) {
        const [parentLead] = await tx
          .select({ id: leads.id, contactId: leads.contactId })
          .from(leads)
          .where(eq(leads.id, existingTouchpoint.leadId))
          .limit(1);

        if (parentLead) {
          return {
            result: {
              lead_id: parentLead.id,
              contact_id: parentLead.contactId,
              touchpoint_id: existingTouchpoint.id,
              deduplicated_contact: true,
              idempotent_replay: true,
            },
            isNewContact: false,
          };
        }
      }
    }

    // 2. Contact deduplication by (workspace_id, phone_e164) or (workspace_id, email_lower)
    const contactConditions = [];
    if (phoneE164) {
      contactConditions.push(eq(contacts.phoneE164, phoneE164));
    }
    if (emailLower) {
      contactConditions.push(eq(contacts.emailLower, emailLower));
    }

    let [contact] = await tx
      .select()
      .from(contacts)
      .where(and(eq(contacts.workspaceId, workspaceId), or(...contactConditions)))
      .limit(1);

    let isNewContact = false;

    if (!contact) {
      const insertedContacts = await tx
        .insert(contacts)
        .values({
          workspaceId,
          fullName: input.full_name?.trim() || null,
          phoneE164,
          emailLower,
        })
        .onConflictDoNothing()
        .returning();

      if (insertedContacts[0]) {
        contact = insertedContacts[0];
        isNewContact = true;
      } else {
        // Concurrent insert race condition fallback (EC-10)
        const [racedContact] = await tx
          .select()
          .from(contacts)
          .where(and(eq(contacts.workspaceId, workspaceId), or(...contactConditions)))
          .limit(1);
        if (!racedContact) {
          throw new AppError(500, "CONTACT_UPSERT_FAILED", "Unable to resolve contact record.");
        }
        contact = racedContact;
      }
    } else {
      const updates: Partial<typeof contacts.$inferInsert> = {};
      if (!contact.fullName && input.full_name?.trim()) {
        updates.fullName = input.full_name.trim();
      }
      if (!contact.phoneE164 && phoneE164) {
        updates.phoneE164 = phoneE164;
      }
      if (!contact.emailLower && emailLower) {
        updates.emailLower = emailLower;
      }
      if (Object.keys(updates).length > 0) {
        try {
          const [updated] = await tx
            .update(contacts)
            .set({ ...updates, updatedAt: new Date() })
            .where(and(eq(contacts.id, contact.id), eq(contacts.workspaceId, workspaceId)))
            .returning();
          if (updated) {
            contact = updated;
          }
        } catch {
          // Ignore enrichment conflict if another contact already owns the secondary identifier.
        }
      }
    }

    // 3. Attach to an existing open lead for this contact (preserves multi-touch First/Last-Touch history)
    //    or create a new lead when no open lead exists (enforcing monthly lead quota).
    const existingOpenLeads = await tx
      .select({
        id: leads.id,
        idempotencyKey: leads.idempotencyKey,
        amountMinor: leads.amountMinor,
      })
      .from(leads)
      .innerJoin(pipelineStages, eq(leads.stageId, pipelineStages.id))
      .where(
        and(
          eq(leads.workspaceId, workspaceId),
          eq(leads.contactId, contact.id),
          eq(pipelineStages.stageType, "open"),
        ),
      )
      .orderBy(desc(leads.createdAt))
      .limit(1);

    let leadId = existingOpenLeads[0]?.id;

    if (!leadId) {
      const now = new Date();
      const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
      const monthEnd = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));

      const [quotaCount] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(leads)
        .where(
          and(
            eq(leads.workspaceId, workspaceId),
            gte(leads.createdAt, monthStart),
            lt(leads.createdAt, monthEnd),
          ),
        );

      if ((quotaCount?.count ?? 0) >= workspace.monthlyLeadLimit) {
        throw new AppError(
          429,
          "QUOTA_EXCEEDED",
          "Monthly lead limit exceeded for this workspace plan.",
        );
      }

      const [defaultStage] = await tx
        .select({ id: pipelineStages.id })
        .from(pipelineStages)
        .where(
          and(
            eq(pipelineStages.workspaceId, workspaceId),
            eq(pipelineStages.stageType, "open"),
          ),
        )
        .orderBy(asc(pipelineStages.position))
        .limit(1);

      if (!defaultStage) {
        throw new AppError(
          500,
          "PIPELINE_UNINITIALIZED",
          "Workspace has no open pipeline stages.",
        );
      }

      const defaultTitle =
        input.title?.trim() ||
        input.full_name?.trim() ||
        (input.utm_campaign ? `Lead (${input.utm_campaign})` : "Inbound Lead");

      const [insertedLead] = await tx
        .insert(leads)
        .values({
          workspaceId,
          contactId: contact.id,
          stageId: defaultStage.id,
          title: defaultTitle,
          amountMinor: input.amount_minor ?? 0,
          currency: input.currency ?? "KZT",
          idempotencyKey,
        })
        .returning({ id: leads.id });

      if (!insertedLead) {
        throw new AppError(500, "LEAD_INSERT_FAILED", "Failed to create lead.");
      }

      leadId = insertedLead.id;
    } else {
      await tx
        .update(leads)
        .set({
          updatedAt: new Date(),
          ...(existingOpenLeads[0] && !existingOpenLeads[0].idempotencyKey && idempotencyKey
            ? { idempotencyKey }
            : {}),
          ...(existingOpenLeads[0] &&
          existingOpenLeads[0].amountMinor === 0 &&
          (input.amount_minor ?? 0) > 0
            ? { amountMinor: input.amount_minor }
            : {}),
        })
        .where(and(eq(leads.id, leadId), eq(leads.workspaceId, workspaceId)));
    }

    // 4. Always append an immutable touchpoint record
    const payloadToStore: Record<string, unknown> = {
      ...(params.rawPayload ?? {}),
      ...(idempotencyKey ? { _idempotency_key: idempotencyKey } : {}),
    };

    const [insertedTouchpoint] = await tx
      .insert(touchpoints)
      .values({
        workspaceId,
        leadId,
        sourceType: input.source_type ?? "webhook",
        utmSource: input.utm_source?.trim() || null,
        utmMedium: input.utm_medium?.trim() || null,
        utmCampaign: input.utm_campaign?.trim() || null,
        utmContent: input.utm_content?.trim() || null,
        utmTerm: input.utm_term?.trim() || null,
        referrer: input.referrer?.trim() || null,
        rawPayload: Object.keys(payloadToStore).length > 0 ? payloadToStore : null,
        occurredAt,
      })
      .returning({ id: touchpoints.id });

    if (!insertedTouchpoint) {
      throw new AppError(500, "TOUCHPOINT_INSERT_FAILED", "Failed to record touchpoint.");
    }

    return {
      result: {
        lead_id: leadId,
        contact_id: contact.id,
        touchpoint_id: insertedTouchpoint.id,
        deduplicated_contact: !isNewContact,
        idempotent_replay: false,
      },
      isNewContact,
    };
  });

  if (!params.skipTelemetry && !txResult.result.idempotent_replay) {
    const hasUtm = Boolean(
      input.utm_source ||
        input.utm_medium ||
        input.utm_campaign ||
        input.utm_content ||
        input.utm_term,
    );

    await captureTypedServerEvent(workspaceId, PRODUCT_EVENTS.LEAD_INGESTED, {
      workspace_id: workspaceId,
      source_type: input.source_type ?? "webhook",
      is_new_contact: txResult.isNewContact,
      has_utm: hasUtm,
      utm_source: input.utm_source?.trim() || null,
    });
  }

  return txResult.result;
}
