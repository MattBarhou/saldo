import { z } from "zod";
import { Id, Name } from "./common";

export const ERROR_STATUS = Object.freeze({
  VALIDATION: 400,
  AUTH_REQUIRED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  TOO_LARGE: 413,
  RATE_LIMITED: 429,
  PROVIDER_ERROR: 502,
  INTERNAL: 500,
});
export const ErrorCode = z.enum(Object.keys(ERROR_STATUS));
export const BankIssue = z.enum([
  "reauth",
  "consent",
  "unsupported",
  "duplicate",
  "unavailable",
  "revocation",
  "review",
]);
export const PROVIDER_ERROR_MESSAGE =
  "Banking service unavailable. Try again later.";
export const ErrorResponse = z.strictObject({
  error: z.strictObject({
    code: ErrorCode,
    message: Name,
    requestId: Id,
    fields: z.record(Name, z.array(Name).min(1)).optional(),
  }),
});
// Provider failures must not forward SDK messages or free-form field details.
export const ProviderErrorResponse = z.strictObject({
  error: ErrorResponse.shape.error.omit({ fields: true }).extend({
    code: z.literal("PROVIDER_ERROR"),
    message: z.literal(PROVIDER_ERROR_MESSAGE),
  }),
});
export const BankingErrorResponse = z.union([
  ProviderErrorResponse,
  ErrorResponse.extend({
    error: ErrorResponse.shape.error.extend({
      code: ErrorCode.exclude(["PROVIDER_ERROR"]),
    }),
  }),
]);
