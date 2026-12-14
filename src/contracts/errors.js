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
export const ErrorResponse = z.strictObject({
  error: z.strictObject({
    code: ErrorCode,
    message: Name,
    requestId: Id,
    fields: z.record(Name, z.array(Name).min(1)).optional(),
  }),
});
