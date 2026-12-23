import { PostHog } from "posthog-node";
import { getOptionalPostHogConfig } from "@/lib/env";

export const PRODUCT_EVENTS = {
  WORKSPACE_CREATED: "workspace_created",
  DEMO_SESSION_STARTED: "demo_session_started",
  API_KEY_CREATED: "api_key_created",
  API_KEY_REVOKED: "api_key_revoked",
  LEAD_INGESTED: "lead_ingested",
  LEAD_STAGE_CHANGED: "lead_stage_changed",
  CSV_IMPORTED: "csv_imported",
  AD_SPEND_RECORDED: "ad_spend_recorded",
} as const;

export type ProductEventName = (typeof PRODUCT_EVENTS)[keyof typeof PRODUCT_EVENTS];

export interface ProductEventPayloads {
  workspace_created: {
    workspace_id: string;
    plan: "free" | "pro";
  };
  demo_session_started: {
    workspace_id: string;
  };
  api_key_created: {
    workspace_id: string;
    key_prefix: string;
  };
  api_key_revoked: {
    workspace_id: string;
    key_prefix: string;
  };
  lead_ingested: {
    workspace_id: string;
    source_type: "webhook" | "form" | "csv" | "manual";
    is_new_contact: boolean;
    has_utm: boolean;
    utm_source: string | null;
  };
  lead_stage_changed: {
    workspace_id: string;
    lead_id: string;
    from_stage_type: "open" | "won" | "lost";
    to_stage_type: "open" | "won" | "lost";
    has_amount: boolean;
  };
  csv_imported: {
    workspace_id: string;
    total_rows: number;
    matched_rows: number;
    created_leads: number;
    error_count: number;
  };
  ad_spend_recorded: {
    workspace_id: string;
    period_month: string;
    utm_source: string;
    currency: string;
  };
}

export type ProductEventProperties = Record<string, string | number | boolean | null>;

/**
 * Strict allowlist per PostHog event matrix (docs/01_requirements.md Section 4)
 * ensuring no PII fields can ever be forwarded to PostHog.
 */
export const EVENT_ALLOWED_PROPERTIES: Record<ProductEventName, readonly string[]> = {
  workspace_created: ["workspace_id", "plan"],
  demo_session_started: ["workspace_id"],
  api_key_created: ["workspace_id", "key_prefix"],
  api_key_revoked: ["workspace_id", "key_prefix"],
  lead_ingested: ["workspace_id", "source_type", "is_new_contact", "has_utm", "utm_source"],
  lead_stage_changed: ["workspace_id", "lead_id", "from_stage_type", "to_stage_type", "has_amount"],
  csv_imported: ["workspace_id", "total_rows", "matched_rows", "created_leads", "error_count"],
  ad_spend_recorded: ["workspace_id", "period_month", "utm_source", "currency"],
};

export interface EventMatrixSpec {
  event: ProductEventName;
  distinctIdRule: string;
  allowedProperties: readonly string[];
  forbiddenPii: string;
}

export const POSTHOG_EVENT_MATRIX: readonly EventMatrixSpec[] = [
  {
    event: PRODUCT_EVENTS.WORKSPACE_CREATED,
    distinctIdRule: "user_id (UUID)",
    allowedProperties: EVENT_ALLOWED_PROPERTIES.workspace_created,
    forbiddenPii: "workspace name, owner email",
  },
  {
    event: PRODUCT_EVENTS.DEMO_SESSION_STARTED,
    distinctIdRule: "anon_session_id",
    allowedProperties: EVENT_ALLOWED_PROPERTIES.demo_session_started,
    forbiddenPii: "IP, user-agent fingerprint",
  },
  {
    event: PRODUCT_EVENTS.API_KEY_CREATED,
    distinctIdRule: "user_id (UUID)",
    allowedProperties: EVENT_ALLOWED_PROPERTIES.api_key_created,
    forbiddenPii: "plaintext key, key_hash",
  },
  {
    event: PRODUCT_EVENTS.API_KEY_REVOKED,
    distinctIdRule: "user_id (UUID)",
    allowedProperties: EVENT_ALLOWED_PROPERTIES.api_key_revoked,
    forbiddenPii: "plaintext key",
  },
  {
    event: PRODUCT_EVENTS.LEAD_INGESTED,
    distinctIdRule: "workspace_id",
    allowedProperties: EVENT_ALLOWED_PROPERTIES.lead_ingested,
    forbiddenPii: "phone, email, full_name, raw_payload",
  },
  {
    event: PRODUCT_EVENTS.LEAD_STAGE_CHANGED,
    distinctIdRule: "user_id (UUID)",
    allowedProperties: EVENT_ALLOWED_PROPERTIES.lead_stage_changed,
    forbiddenPii: "contact name, phone, email, notes",
  },
  {
    event: PRODUCT_EVENTS.CSV_IMPORTED,
    distinctIdRule: "user_id (UUID)",
    allowedProperties: EVENT_ALLOWED_PROPERTIES.csv_imported,
    forbiddenPii: "filename, CSV row contents",
  },
  {
    event: PRODUCT_EVENTS.AD_SPEND_RECORDED,
    distinctIdRule: "user_id (UUID)",
    allowedProperties: EVENT_ALLOWED_PROPERTIES.ad_spend_recorded,
    forbiddenPii: "—",
  },
];

/**
 * Filters properties against the strict allowlist for the given event name.
 */
export function sanitizeEventProperties(
  event: ProductEventName,
  properties: ProductEventProperties,
): ProductEventProperties {
  const allowed = new Set(EVENT_ALLOWED_PROPERTIES[event]);
  const sanitized: ProductEventProperties = {};
  for (const [key, value] of Object.entries(properties)) {
    if (allowed.has(key)) {
      sanitized[key] = value;
    }
  }
  return sanitized;
}

/**
 * Captures a snake_case product analytics event from server-side handlers.
 * Strictly strips any properties outside the PostHog event matrix allowlist.
 */
export async function captureServerEvent(params: {
  distinctId: string;
  event: ProductEventName;
  workspaceId?: string;
  properties?: ProductEventProperties;
}): Promise<void> {
  const config = getOptionalPostHogConfig();
  if (!config) {
    return;
  }

  const client = new PostHog(config.key, {
    host: config.host,
    flushAt: 1,
    flushInterval: 0,
  });

  const mergedProperties: ProductEventProperties = {
    ...(params.workspaceId ? { workspace_id: params.workspaceId } : {}),
    ...params.properties,
  };

  try {
    client.capture({
      distinctId: params.distinctId,
      event: params.event,
      properties: sanitizeEventProperties(params.event, mergedProperties),
    });
    await client.shutdown();
  } catch {
    // Analytics must never break primary user flows.
  }
}

/**
 * Type-safe helper enforcing exact distinct_id and property contracts per matrix row.
 */
export async function captureTypedServerEvent<K extends ProductEventName>(
  distinctId: string,
  event: K,
  properties: ProductEventPayloads[K],
): Promise<void> {
  await captureServerEvent({
    distinctId,
    event,
    properties: properties as ProductEventProperties,
  });
}
