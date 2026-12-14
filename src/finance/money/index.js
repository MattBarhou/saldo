import { Bps, Cents } from "@/contracts/common";

/** Parse signed CAD decimal text exactly. Reject sub-cent precision. */
export function parseCents(decimalText) {
  if (typeof decimalText !== "string")
    throw new TypeError("Expected decimal text");
  const match = /^([+-]?)(\d+)(?:\.(\d{1,2}))?$/.exec(decimalText.trim());
  if (!match) throw new RangeError("Invalid CAD amount");
  const [, sign, whole, fraction = ""] = match;
  const magnitude = BigInt(whole + fraction.padEnd(2, "0"));
  return Cents.parse(Number(sign === "-" ? -magnitude : magnitude));
}

/** Divide bigint amounts once, rounding half basis points away from zero. */
export function ratioBps(numerator, denominator) {
  if (denominator <= 0n) return null;
  const absolute = numerator < 0n ? -numerator : numerator;
  const rounded = (absolute * 10000n + denominator / 2n) / denominator;
  return Bps.parse(Number(numerator < 0n ? -rounded : rounded));
}
