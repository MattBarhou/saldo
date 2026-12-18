import "server-only";
import { AdapterFailure } from "@/contracts/banking-private";

const issues = new Map();
for (const [issue, codes] of Object.entries({
  reauth: [
    "ITEM_LOGIN_REQUIRED",
    "INVALID_CREDENTIALS",
    "INVALID_MFA",
    "ITEM_LOCKED",
    "PASSWORD_RESET_REQUIRED",
    "USER_SETUP_REQUIRED",
    "INSUFFICIENT_CREDENTIALS",
    "ACCESS_TOKEN_EXPIRED",
    "INVALID_ACCESS_TOKEN",
  ],
  consent: [
    "USER_PERMISSION_REVOKED",
    "USER_ACCOUNT_REVOKED",
    "ACCESS_NOT_GRANTED",
    "ADDITIONAL_CONSENT_REQUIRED",
    "CONSENT_EXPIRED",
    "ITEM_CONSENT_EXPIRED",
    "ITEM_ACCESS_DISABLED",
  ],
  unsupported: [
    "PRODUCTS_NOT_SUPPORTED",
    "PRODUCT_NOT_SUPPORTED",
    "PRODUCT_NOT_ENABLED",
    "PRODUCTS_NOT_ENABLED",
    "INSTITUTION_NOT_SUPPORTED",
    "INSTITUTION_NOT_FOUND",
    "INVALID_INSTITUTION",
    "NO_ACCOUNTS",
    "NO_ELIGIBLE_ACCOUNTS",
    "NO_TRANSACTIONS_ACCOUNTS",
    "ITEM_NOT_SUPPORTED",
    "MFA_NOT_SUPPORTED",
    "NO_ELIGIBLE_ITEMS",
    "UNSUPPORTED_INSTITUTION",
  ],
  review: [
    "INVALID_ACCOUNT_ID",
    "ITEM_NOT_FOUND",
    "ITEM_CONCURRENTLY_DELETED",
    "INVALID_PUBLIC_TOKEN",
    "INVALID_LINK_TOKEN",
  ],
  duplicate: ["ITEM_ALREADY_EXISTS"],
  RESTART_SYNC: ["TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION"],
}))
  for (const code of codes) issues.set(code, issue);

export function issueFor(error) {
  return issues.get(error?.error_code) ?? "unavailable";
}

class Failure extends Error {
  constructor(code) {
    super(AdapterFailure.parse(code));
    this.code = code;
  }
}

export function fail(code = "review") {
  throw new Failure(code);
}

// Keep SDK exceptions (including their headers, body and cause) inside this call.
export async function request(run, project, fallback = "unavailable") {
  let result;
  try {
    result = await run();
  } catch (error) {
    if (error instanceof Failure) throw error;
    fail(fallback === "revocation" ? fallback : issueFor(error?.body ?? error));
  }
  try {
    return project(result);
  } catch (error) {
    if (error instanceof Failure) throw error;
    fail(fallback === "revocation" ? fallback : "review");
  }
}
