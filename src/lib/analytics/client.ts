"use client";

import posthog from "posthog-js";
import {
  sanitizeEventProperties,
  type ProductEventName,
  type ProductEventPayloads,
  type ProductEventProperties,
} from "./events";

/**
 * Captures a non-PII product event in the browser only when PostHog is initialized.
 */
export function captureClientEvent<K extends ProductEventName>(
  event: K,
  properties: ProductEventPayloads[K],
): void {
  if (typeof window === "undefined") {
    return;
  }

  try {
    const sanitized = sanitizeEventProperties(event, properties as ProductEventProperties);
    posthog.capture(event, sanitized);
  } catch {
    // Never break UI interactions due to telemetry.
  }
}
