/**
 * Normalizes a phone number into E.164 format where possible.
 * Handles Kazakhstan/CIS local formats such as `8 (701) 123-45-67` -> `+77011234567`.
 */
export function normalizePhone(rawPhone: string): string | null {
  const trimmed = rawPhone.trim();
  if (!trimmed) {
    return null;
  }

  const hasLeadingPlus = trimmed.startsWith("+");
  const digits = trimmed.replace(/\D/g, "");

  if (digits.length < 10 || digits.length > 15) {
    return null;
  }

  if (hasLeadingPlus) {
    return `+${digits}`;
  }

  // Local Kazakhstan/CIS 11-digit format starting with 87... -> +77...
  if (digits.length === 11 && digits.startsWith("87")) {
    return `+7${digits.slice(1)}`;
  }

  // 11-digit format already starting with 77... -> +77...
  if (digits.length === 11 && digits.startsWith("7")) {
    return `+${digits}`;
  }

  // 10-digit local mobile number starting with 7... -> +77...
  if (digits.length === 10 && digits.startsWith("7")) {
    return `+7${digits}`;
  }

  return `+${digits}`;
}

/**
 * Normalizes an email address for workspace-scoped deduplication.
 */
export function normalizeEmail(rawEmail: string): string | null {
  const normalized = rawEmail.trim().toLowerCase();
  if (!normalized || !normalized.includes("@")) {
    return null;
  }
  return normalized;
}
