import "server-only";
import { createPublicKey, verify, timingSafeEqual } from "node:crypto";
import { bankingRuntime } from "./runtime";
import { sha256 } from "./crypto";

export class InvalidWebhook extends Error {}
function requireValid(valid) {
  if (!valid) throw new InvalidWebhook();
}
function decode(segment) {
  const bytes = Buffer.from(segment, "base64url");
  requireValid(bytes.toString("base64url") === segment);
  return bytes;
}
function parse(bytes) {
  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    throw new InvalidWebhook();
  }
}

/** Verify the signed digest over the exact bytes before decoding any event fields. */
export async function acceptWebhook(bytes, jwt, bank) {
  requireValid(
    typeof jwt === "string" &&
      jwt.length <= 4096 &&
      /^[\w-]+\.[\w-]+\.[\w-]+$/.test(jwt),
  );
  const [header, payload, signature] = jwt.split(".");
  const metadata = parse(decode(header));
  requireValid(
    metadata?.alg === "ES256" &&
      typeof metadata.kid === "string" &&
      /^[\w-]{1,128}$/.test(metadata.kid) &&
      Object.keys(metadata).every((k) => ["alg", "kid", "typ"].includes(k)),
  );
  const sig = decode(signature);
  requireValid(sig.length === 64);
  bank ??= bankingRuntime();
  const { adapter, client } = bank.provider();
  const key = await adapter.getVerificationKey(client, metadata.kid);
  const now = Math.floor(Date.now() / 1000);
  requireValid(
    key?.kid === metadata.kid &&
      key.alg === "ES256" &&
      key.kty === "EC" &&
      key.crv === "P-256" &&
      key.use === "sig" &&
      Number.isSafeInteger(key.created_at) &&
      key.created_at <= now + 30 &&
      (key.expired_at === null ||
        (Number.isSafeInteger(key.expired_at) && key.expired_at > now)),
  );
  const signed = header + "." + payload;
  try {
    const publicKey = createPublicKey({
      format: "jwk",
      key: { kty: key.kty, crv: key.crv, x: key.x, y: key.y },
    });
    requireValid(
      verify(
        "sha256",
        Buffer.from(signed),
        { key: publicKey, dsaEncoding: "ieee-p1363" },
        sig,
      ),
    );
  } catch {
    throw new InvalidWebhook();
  }
  const claims = parse(decode(payload));
  requireValid(
    Number.isSafeInteger(claims?.iat) &&
      claims.iat >= now - 300 &&
      claims.iat <= now + 30 &&
      claims.iat >= key.created_at - 30 &&
      (claims.exp === undefined ||
        (Number.isSafeInteger(claims.exp) && claims.exp > now)) &&
      typeof claims.request_body_sha256 === "string" &&
      /^[\da-f]{64}$/.test(claims.request_body_sha256) &&
      timingSafeEqual(
        Buffer.from(sha256(bytes), "hex"),
        Buffer.from(claims.request_body_sha256, "hex"),
      ),
  );
  const event = parse(bytes);
  if (
    !event ||
    (event.environment && event.environment !== bank.environment) ||
    typeof event.item_id !== "string" ||
    !event.item_id
  )
    return;
  const code = event.webhook_code;
  let action;
  if (
    event.webhook_type === "TRANSACTIONS" &&
    code === "SYNC_UPDATES_AVAILABLE"
  )
    action = "sync";
  if (event.webhook_type === "ITEM") {
    if (
      [
        "USER_PERMISSION_REVOKED",
        "USER_ACCOUNT_REVOKED",
        "PENDING_EXPIRATION",
        "PENDING_DISCONNECT",
      ].includes(code)
    )
      action = "consent";
    else if (
      code === "ERROR" &&
      event.error?.error_code === "ITEM_LOGIN_REQUIRED"
    )
      action = "reauth";
    else if (code === "LOGIN_REPAIRED") action = "repaired";
    else if (["ERROR", "NEW_ACCOUNTS_AVAILABLE"].includes(code))
      action = "sync";
  }
  // Deduplicate signing input, so alternate ECDSA encodings cannot bypass replay protection.
  if (action)
    await bank.rpc("webhook", {
      env: bank.environment,
      item: event.item_id,
      digest_hex: sha256(signed),
      event: action,
    });
}
