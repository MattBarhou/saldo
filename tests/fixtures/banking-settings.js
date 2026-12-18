import { randomBytes } from "node:crypto";

export function sandboxSettings(origin) {
  return {
    APP_ORIGIN: origin,
    SUPABASE_URL: "https://db.invalid",
    SUPABASE_SECRET_KEY: "synthetic-service",
    SUPABASE_PUBLISHABLE_KEY: "synthetic-publish",
    PLAID_ENV: "sandbox",
    PLAID_CLIENT_ID: "synthetic-id",
    PLAID_SECRET: "synthetic-private-canary",
    PLAID_PRODUCTION_ENABLED: "false",
    PLAID_WEBHOOK_URL: origin + "/api/plaid/webhook",
    PLAID_REDIRECT_URI: origin + "/accounts/oauth",
    BANK_TOKEN_KEYS: JSON.stringify({ v1: randomBytes(32).toString("base64") }),
    BANK_TOKEN_KEY_VERSION: "v1",
    BANK_WORKER_SECRET: randomBytes(32).toString("base64url"),
  };
}
