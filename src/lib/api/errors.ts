import * as Sentry from "@sentry/nextjs";
import { NextResponse } from "next/server";
import { ZodError } from "zod";

export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    details?: unknown[];
  };
}

export class AppError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown[];

  constructor(status: number, code: string, message: string, details?: unknown[]) {
    super(message);
    this.name = "AppError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

/**
 * Builds a consistent JSON error response matching docs/02_architecture.md.
 */
export function apiError(
  status: number,
  code: string,
  message: string,
  details?: unknown[],
): NextResponse<ApiErrorBody> {
  return NextResponse.json(
    {
      error: {
        code,
        message,
        ...(details ? { details } : {}),
      },
    },
    { status },
  );
}

/**
 * Maps thrown domain, validation, database, or unexpected errors to safe HTTP responses.
 */
export function handleApiError(error: unknown): NextResponse<ApiErrorBody> {
  if (error instanceof AppError) {
    return apiError(error.status, error.code, error.message, error.details);
  }

  if (error instanceof ZodError) {
    const details = error.issues.map((issue) => ({
      path: issue.path.join("."),
      message: issue.message,
      code: issue.code,
    }));

    const hasMissingContact = error.issues.some(
      (issue) => issue.message === "MISSING_CONTACT_IDENTIFIER",
    );

    return apiError(
      422,
      hasMissingContact ? "MISSING_CONTACT_IDENTIFIER" : "VALIDATION_ERROR",
      hasMissingContact
        ? "At least one valid phone number or email address is required."
        : "Request validation failed.",
      details,
    );
  }

  if (error instanceof SyntaxError) {
    return apiError(400, "INVALID_JSON", "Request body must be valid JSON.");
  }

  if (typeof error === "object" && error !== null && "code" in error) {
    const pgCode = String((error as { code?: unknown }).code);
    if (pgCode === "22P02") {
      return apiError(400, "INVALID_ID", "Invalid identifier format.");
    }
    if (pgCode === "23505") {
      return apiError(409, "CONFLICT", "Resource already exists with conflicting unique value.");
    }
    if (pgCode === "23503") {
      return apiError(400, "REFERENCE_ERROR", "Referenced record does not exist.");
    }
  }

  Sentry.captureException(error);
  return apiError(500, "INTERNAL_ERROR", "An unexpected server error occurred.");
}
