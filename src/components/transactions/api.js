import { BankingErrorResponse } from "@/contracts/errors";

/** Only pass validated DTOs or sanitized API errors to client components. */
export async function request(
  path,
  schema,
  { method = "GET", input, signal, idempotencyKey } = {},
) {
  const response = await fetch("/api/" + path, {
    method,
    signal,
    credentials: "same-origin",
    cache: "no-store",
    redirect: "error",
    referrerPolicy: "no-referrer",
    headers: input
      ? {
          "Content-Type": "application/json",
          ...(idempotencyKey && { "Idempotency-Key": idempotencyKey }),
        }
      : undefined,
    body: input ? JSON.stringify(input) : undefined,
  });
  if (response.status === 401) window.location.replace("/login");
  if (response.status === 204 && !schema) return;
  const body = await response.json();
  if (!response.ok) throw BankingErrorResponse.parse(body).error;
  if (!schema) throw new Error("Expected 204");
  return schema.parse(body).data;
}
