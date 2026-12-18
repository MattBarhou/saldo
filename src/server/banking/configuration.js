import "server-only";
import { BankEnvironment } from "@/contracts/banking-private";
import { fail } from "@/server/http/errors";
import { keyRing } from "./crypto";

export function workerSecret(env = process.env) {
  const value = env.BANK_WORKER_SECRET;
  if (
    !/^[A-Za-z0-9_-]{43}$/.test(value ?? "") ||
    Buffer.from(value, "base64url").toString("base64url") !== value
  )
    fail("PROVIDER_ERROR");
  return value;
}

/** Validate only on banking calls. G1 needs no Plaid or service credentials. */
export function configuration(env = process.env) {
  try {
    const environment = BankEnvironment.parse(env.PLAID_ENV);
    const production = environment === "production";
    const url = new URL(env.SUPABASE_URL);
    const origin = new URL(env.APP_ORIGIN);
    const redirectUri = env.PLAID_REDIRECT_URI,
      webhookUrl = env.PLAID_WEBHOOK_URL;
    const clientId = env.PLAID_CLIENT_ID,
      secret = env.PLAID_SECRET;
    const credentials = [
      clientId,
      secret,
      env.SUPABASE_PUBLISHABLE_KEY,
      env.SUPABASE_SECRET_KEY,
      workerSecret(env),
    ];
    const ring = keyRing(env.BANK_TOKEN_KEYS, env.BANK_TOKEN_KEY_VERSION);
    if (
      credentials.some((s) => !s || !/^[!-~]+$/.test(s)) ||
      (!production && env.PLAID_PRODUCTION_ENABLED === "true") ||
      new Set(credentials).size !== credentials.length ||
      [...ring.keys.values()].some(
        (key) =>
          credentials.includes(key.toString("base64url")) ||
          credentials.includes(key.toString("base64")),
      ) ||
      origin.origin !== env.APP_ORIGIN ||
      origin.protocol !== "https:" ||
      (url.protocol !== "https:" &&
        (production ||
          url.protocol !== "http:" ||
          !["localhost", "127.0.0.1"].includes(url.hostname))) ||
      ![url.origin, url.origin + "/"].includes(env.SUPABASE_URL) ||
      redirectUri !== origin.origin + "/accounts/oauth" ||
      webhookUrl !== origin.origin + "/api/plaid/webhook" ||
      !["true", "false"].includes(env.PLAID_PRODUCTION_ENABLED ?? "false") ||
      (production &&
        (env.PLAID_PRODUCTION_ENABLED !== "true" ||
          env.NODE_ENV !== "production" ||
          env.VERCEL_ENV !== "production" ||
          [origin, url].some(
            (u) =>
              !u.hostname.includes(".") ||
              /^(127\.|0\.)|\.(localhost|local)$/.test(u.hostname),
          )))
    )
      fail("PROVIDER_ERROR");
    return {
      environment,
      clientId,
      secret,
      redirectUri,
      webhookUrl,
      ring,
      url: url.origin,
      dbKey: env.SUPABASE_SECRET_KEY,
    };
  } catch {
    fail("PROVIDER_ERROR");
  }
}

/** Only this discriminator may be serialized into the authenticated layout. */
export function bankingEnvironment(env = process.env) {
  try {
    return configuration(env).environment;
  } catch {
    return null;
  }
}
