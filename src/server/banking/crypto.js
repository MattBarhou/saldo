import "server-only";
import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  createHash,
} from "node:crypto";

export const sha256 = (value) =>
  createHash("sha256").update(value).digest("hex");

function decode(value, length) {
  const bytes = Buffer.from(value, "base64");
  if (
    bytes.toString("base64") !== value ||
    !bytes.length ||
    (length && bytes.length !== length)
  )
    throw new Error("Invalid encoding");
  return bytes;
}

/** Require canonical padded base64, independent 256-bit keys and an explicit writer version. */
export function keyRing(serialized, version) {
  const entries = JSON.parse(serialized);
  // Valid version labels and Base64 values contain no colons. Detect duplicate
  // JSON members before accepting JSON.parse's last-writer-wins result.
  if (
    !entries ||
    typeof entries !== "object" ||
    Array.isArray(entries) ||
    serialized.split(":").length !== Object.keys(entries).length + 1
  )
    throw new Error("Invalid keys");
  const keys = new Map();
  for (const [id, key] of Object.entries(entries)) {
    if (!/^[a-zA-Z0-9_-]{1,32}$/.test(id)) throw new Error("Invalid version");
    keys.set(id, decode(key, 32));
  }
  if (!keys.has(version) || new Set(Object.values(entries)).size !== keys.size)
    throw new Error("Invalid keys");
  return { keys, version };
}

export function identity({ userId, environment, connectionId }, itemId) {
  return ["access", userId, environment, connectionId, itemId];
}

/** AAD is a fixed-order JSON array so opaque provider IDs need no delimiter escaping. */
export function seal({ keys, version }, binding, token) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", keys.get(version), nonce, {
    authTagLength: 16,
  });
  cipher.setAAD(Buffer.from(JSON.stringify([version, ...binding])));
  const ciphertext = Buffer.concat([
    cipher.update(token, "utf8"),
    cipher.final(),
  ]);
  return {
    version,
    nonce: nonce.toString("base64"),
    ciphertext: ciphertext.toString("base64"),
    tag: cipher.getAuthTag().toString("base64"),
  };
}

export function unseal({ keys }, binding, { version, nonce, tag, ciphertext }) {
  const cipher = createDecipheriv(
    "aes-256-gcm",
    keys.get(version),
    decode(nonce, 12),
    { authTagLength: 16 },
  );
  cipher.setAAD(Buffer.from(JSON.stringify([version, ...binding])));
  cipher.setAuthTag(decode(tag, 16));
  return Buffer.concat([
    cipher.update(decode(ciphertext)),
    cipher.final(),
  ]).toString("utf8");
}
