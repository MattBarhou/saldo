import "server-only";
import { PlaidClient, PlaidEnvironment } from "plaid";
import { z } from "zod";
import { BankEnvironment } from "@/contracts/banking-private";
import { fail } from "@/finance/plaid/failures";

const credential = z.string().regex(/^[!-~]+$/);
const configuration = z.strictObject({
  environment: BankEnvironment,
  clientId: credential,
  secret: credential,
});

// SDK 52 parses Response.text() using JSON.parse. Preserve the source lexeme
// before binary floating point can erase sub-cent digits. Fail closed on older Node.
function preserveDecimal(key, value, context) {
  if (
    typeof value === "number" &&
    ["amount", "current", "available"].includes(key)
  )
    return context?.source ?? "invalid";
  return value;
}

function transport(origin) {
  return async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.origin !== origin) fail("unavailable");
    const response = await fetch(input, {
      ...init,
      cache: "no-store",
      redirect: "error",
    });
    if (
      !response.ok ||
      ![
        "/accounts/get",
        "/accounts/balance/get",
        "/transactions/sync",
      ].includes(url.pathname)
    )
      return response;
    const body = JSON.parse(await response.text(), preserveDecimal);
    return Response.json(body, { status: response.status });
  };
}

/** Construct only after B5 has authorized the deployment, owner and Item. */
export function createClient(options) {
  if (JSON.parse("1.00", (_, value, context) => context?.source) !== "1.00")
    fail("unavailable");
  const result = configuration.safeParse(options);
  if (!result.success) fail("unavailable");
  const { environment, clientId, secret } = result.data;
  if (process.env.PLAID_ENV && process.env.PLAID_ENV !== environment)
    fail("unavailable");
  const production = environment === "production";
  if (
    production &&
    (process.env.NODE_ENV !== "production" ||
      process.env.PLAID_PRODUCTION_ENABLED !== "true" ||
      process.env.PLAID_ENV !== "production" ||
      process.env.VERCEL_ENV !== "production")
  )
    fail("unavailable");
  const origin = production
    ? PlaidEnvironment.Production
    : PlaidEnvironment.Sandbox;
  try {
    return new PlaidClient({
      clientId,
      secret,
      environment: origin,
      maxRetries: 0,
      timeoutInSeconds: 15,
      logging: { silent: true },
      fetch: transport(origin),
    });
  } catch {
    fail("unavailable");
  }
}
