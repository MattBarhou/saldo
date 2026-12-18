import {
  ERROR_STATUS,
  ErrorResponse,
  PROVIDER_ERROR_MESSAGE,
} from "@/contracts/errors";

const messages = {
  PROVIDER_ERROR: PROVIDER_ERROR_MESSAGE,
  VALIDATION: "Check your input.",
  AUTH_REQUIRED: "Sign in to continue.",
  FORBIDDEN: "Request denied.",
  NOT_FOUND: "Record not found.",
  CONFLICT: "Record changed. Refresh and try again.",
  TOO_LARGE: "Request too large.",
  RATE_LIMITED: "Please try again later.",
  INTERNAL: "Unable to complete request.",
};

export class Failure extends Error {}

export function fail(code) {
  throw new Failure(code);
}

export function validate(schema, value) {
  const result = schema.safeParse(value);
  if (!result.success) fail("VALIDATION");
  return result.data;
}

export function errorResponse(error, headers) {
  const code = error instanceof Failure ? error.message : "INTERNAL";
  return Response.json(
    ErrorResponse.parse({
      error: { code, message: messages[code], requestId: crypto.randomUUID() },
    }),
    { status: ERROR_STATUS[code], headers },
  );
}
