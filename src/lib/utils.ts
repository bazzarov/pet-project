export type ClassValue =
  | string
  | number
  | boolean
  | null
  | undefined
  | Record<string, boolean | null | undefined>
  | ClassValue[];

function flattenClassValue(input: ClassValue, out: string[]): void {
  if (!input) {
    return;
  }
  if (typeof input === "string" || typeof input === "number") {
    out.push(String(input));
    return;
  }
  if (Array.isArray(input)) {
    for (const item of input) {
      flattenClassValue(item, out);
    }
    return;
  }
  if (typeof input === "object") {
    for (const [key, enabled] of Object.entries(input)) {
      if (enabled) {
        out.push(key);
      }
    }
  }
}

/**
 * Merges conditional Tailwind class names cleanly without external runtime dependencies.
 */
export function cn(...inputs: ClassValue[]): string {
  const classes: string[] = [];
  for (const input of inputs) {
    flattenClassValue(input, classes);
  }
  return classes.join(" ");
}

/**
 * Formats minor currency units (e.g. tiyn/cents) into a localized major currency display string.
 * Returns "—" for null or non-finite values.
 */
export function formatMinorCurrency(
  amountMinor: number | null | undefined,
  currency = "KZT",
): string {
  if (amountMinor === null || amountMinor === undefined || !Number.isFinite(amountMinor)) {
    return "—";
  }

  const major = amountMinor / 100;
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: currency.toUpperCase(),
      maximumFractionDigits: major % 1 === 0 ? 0 : 2,
    }).format(major);
  } catch {
    return `${major.toLocaleString("en-US")} ${currency.toUpperCase()}`;
  }
}

/**
 * Escapes CSV cell values to mitigate CSV formula injection (=, +, -, @, tab, CR)
 * and properly quotes commas/newlines/quotes.
 */
export function escapeCsvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) {
    return "";
  }
  let text = String(value);
  if (/^[=+\-@\t\r]/.test(text)) {
    text = `'${text}`;
  }
  if (/[",\n\r]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

/**
 * Converts an arbitrary organization name into a URL-safe lowercase slug.
 */
export function slugify(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
}
