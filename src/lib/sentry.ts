import type { ErrorEvent } from "@sentry/nextjs";

const SENSITIVE_HEADERS = new Set(["authorization", "cookie", "x-api-key"]);

/**
 * Removes sensitive headers, cookies, and raw request bodies before sending events to Sentry.
 */
export function scrubSentryEvent(event: ErrorEvent): ErrorEvent {
  if (event.request) {
    if (event.request.headers) {
      const sanitizedHeaders: Record<string, string> = {};
      for (const [key, value] of Object.entries(event.request.headers)) {
        sanitizedHeaders[key] = SENSITIVE_HEADERS.has(key.toLowerCase()) ? "[Filtered]" : value;
      }
      event.request.headers = sanitizedHeaders;
    }
    delete event.request.cookies;
    delete event.request.data;
  }

  if (event.user) {
    delete event.user.email;
    delete event.user.ip_address;
    delete event.user.username;
  }

  return event;
}
