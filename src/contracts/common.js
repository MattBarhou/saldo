import { z } from "zod";

export const DEFAULT_CURRENCY = "CAD";
export const REPORTING_TIMEZONE = "America/Toronto";
export const DEFAULT_CATEGORIES = Object.freeze({
  housing: "Housing",
  groceries: "Groceries",
  dining: "Dining",
  transport: "Transport",
  utilities: "Utilities",
  shopping: "Shopping",
  health: "Health",
  entertainment: "Entertainment",
  subscriptions: "Subscriptions",
  income: "Income",
  transfers: "Transfers",
  uncategorized: "Uncategorized",
});

export const Id = z.uuid();
export const DateOnly = z.iso
  .date()
  .refine((value) => !value.startsWith("0000"));
export const Month = z.string().regex(/^(?!0000)\d{4}-(0[1-9]|1[0-2])$/);
export const Period = z.union([Month, z.string().regex(/^(?!0000)\d{4}$/)]);
export const Instant = z.iso.datetime();
export const Currency = z.literal(DEFAULT_CURRENCY);
export const Cents = z.int();
export const Bps = z.int();
export const Kind = z.enum([
  "expense",
  "income",
  "refund",
  "transfer",
  "cardPayment",
]);
export const Status = z.enum(["pending", "posted"]);
export const Source = z.enum(["manual", "csv", "plaid"]);
export const AccountType = z.enum(["chequing", "savings", "credit"]);
export const CategorySource = z.enum([
  "override",
  "rule",
  "provider",
  "default",
]);
export const CategoryKey = z.enum(Object.keys(DEFAULT_CATEGORIES));
export const Name = z.string().trim().min(1);
export const Query = z.strictObject({
  period: Period,
  accountId: Id.optional(),
  categoryId: Id.optional(),
});
export const IdParams = z.strictObject({ id: Id });
export const EmptyInput = z.strictObject({});
export const LoginInput = z.strictObject({
  email: z.email(),
  password: z.string().min(1),
});

/**
 * Wrap a resource, page or array schema in the HTTP success envelope.
 * @template {z.ZodType} T
 * @param {T} schema
 */
export const success = (schema) => z.strictObject({ data: schema });
export const LoginResponse = success(
  z.strictObject({ authenticated: z.literal(true) }),
);
/** @param {object} patch */
export const hasChanges = (patch) =>
  Object.values(patch).some((value) => value !== undefined);
