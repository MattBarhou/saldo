import { z } from "zod";
import {
  Id,
  Name,
  DateOnly,
  Instant,
  Month,
  Currency,
  Cents,
  Bps,
  Kind,
  Status,
  Source,
  CategorySource,
  CategoryKey,
  Query,
  success,
  hasChanges,
} from "./common";

export const Category = z.strictObject({
  id: Id,
  key: CategoryKey,
  name: Name,
  colorKey: CategoryKey,
});
export const RuleInput = z.strictObject({
  merchantKey: Name,
  categoryId: Id,
  priority: z.int(),
});
export const Rule = RuleInput.extend({ id: Id });

const Merchant = Name.max(160);
const Note = z.string().max(500);
const manualFields = {
  accountId: Id,
  date: DateOnly,
  merchant: Merchant,
  amountCents: Cents.refine((value) => value !== 0),
  kind: Kind,
  categoryId: Id.optional(),
  refundOfId: Id.optional(),
  note: Note.optional(),
};

// Partial edits must also be validated after merging with the stored record.
/** @param {{kind?:z.infer<typeof Kind>, amountCents?:number, refundOfId?:string|null}} fields */
export function validKind({ kind, amountCents, refundOfId }) {
  if (!kind) return true;
  if (refundOfId && kind !== "refund") return false;
  if (amountCents === undefined) return true;
  if (kind === "expense") return amountCents < 0;
  if (kind === "income" || kind === "refund") return amountCents > 0;
  return true;
}
export const TransactionInput = z.strictObject(manualFields).refine(validKind);
export const DuplicateDecision = z.enum(["keep", "exclude"]);
const editable = z
  .strictObject({
    merchant: Merchant,
    kind: Kind,
    categoryId: Id.nullable(),
    refundOfId: Id.nullable(),
    note: Note.nullable(),
    duplicateDecision: DuplicateDecision,
  })
  .partial();
export const ImportedTransactionPatch = editable
  .refine(hasChanges)
  .refine(validKind);
export const TransactionPatch = z
  .strictObject(manualFields)
  .partial()
  .extend(editable.shape)
  .refine(hasChanges)
  .refine(validKind);

/** @typedef {z.infer<typeof Transaction>} TransactionRecord */
export const Transaction = z
  .strictObject({
    ...manualFields,
    id: Id,
    currency: Currency,
    categoryId: Id,
    status: Status,
    source: Source,
    categorySource: CategorySource,
    recurring: z.boolean(),
    duplicateOfId: Id.nullable(),
    refundOfId: Id.nullable(),
    note: Note.nullable(),
    updatedAt: Instant,
  })
  .refine(validKind)
  .refine((row) => row.id !== row.duplicateOfId && row.id !== row.refundOfId);

const PageNumber = z.int().positive();
const PageSize = PageNumber.max(100);
/** @param {z.ZodNumber} schema */
const queryNumber = (schema) =>
  z.union([schema, z.string().regex(/^\d+$/).transform(Number).pipe(schema)]);
export const TransactionQuery = Query.extend({
  q: z.string().max(100).optional(),
  kind: Kind.optional(),
  status: Status.optional(),
  sort: z.enum(["date", "merchant", "amountCents"]).default("date"),
  direction: z.enum(["desc", "asc"]).default("desc"),
  page: queryNumber(PageNumber).default(1),
  pageSize: queryNumber(PageSize).default(25),
});
export const Page = z
  .strictObject({
    items: Transaction.array(),
    page: PageNumber,
    pageSize: PageSize,
    total: z.int().nonnegative(),
  })
  .refine(
    ({ items, pageSize, total }) =>
      items.length <= pageSize && items.length <= total,
  );

export const BudgetQuery = z.strictObject({ month: Month });
export const BudgetInput = BudgetQuery.extend({
  categoryId: Id,
  limitCents: Cents.positive(),
});
/** @typedef {z.infer<typeof Budget>} BudgetRecord */
export const Budget = BudgetInput.extend({
  id: Id,
  spentCents: Cents,
  remainingCents: Cents,
  progressBps: Bps,
  overspent: z.boolean(),
});
export const TransactionResponse = success(Transaction);
export const PageResponse = success(Page);
export const CategoriesResponse = success(Category.array());
export const RuleResponse = success(Rule);
export const RulesResponse = success(Rule.array());
export const BudgetResponse = success(Budget);
export const BudgetsResponse = success(Budget.array());
