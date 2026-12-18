import { expect, it, vi } from "vitest";
import { prepareSync } from "@/finance/plaid/reconcile";
import { findDuplicates } from "@/finance/ledger/duplicates";
import { SyncBatch } from "@/contracts/banking-private";
import {
  initialInput,
  pages,
  changes,
  snapshot,
  duplicatePair,
  unsupported,
  claim,
  ownerGraphs,
} from "../../../tests/fixtures/banking";
import { adapterDouble } from "../../../tests/fixtures/banking-doubles";
import { categoryIds, rules } from "../../../tests/fixtures/ledger";

vi.mock("server-only", () => ({}));

const [initial] = pages.initial;
const [hold, purchase] = initial.added;
const [manual, linked] = duplicatePair;
const existing = {
  row: linked,
  externalId: purchase.externalId,
  suppressed: false,
};
const incremental = { ...initialInput, pages: pages.incremental };

it("prepares the recorded cross-page batch exactly and deterministically", async () => {
  const adapter = adapterDouble(pages.incremental);
  const first = await adapter.syncPage({}, "synthetic", claim.cursor);
  const last = await adapter.syncPage({}, "synthetic", first.nextCursor);
  const input = { ...initialInput, pages: [first, last] };
  const batch = SyncBatch.parse({ snapshot, changes: prepareSync(input) });
  expect(batch.changes).toEqual(changes);
  expect(prepareSync(input)).toEqual(changes);
  expect(input).toEqual(incremental);
});

it("refuses interrupted, reordered and cyclic pagination", async () => {
  const adapter = adapterDouble(pages.interrupted);
  const first = await adapter.syncPage({}, "synthetic", claim.cursor);
  await expect(
    adapter.syncPage({}, "synthetic", first.nextCursor),
  ).rejects.toThrow();
  for (const sequence of [
    [],
    [first],
    [initial, first],
    [first, first, initial],
  ])
    expect(() => prepareSync({ ...initialInput, pages: sequence })).toThrow(
      "review",
    );
});

it("retains a posted replacement even with a same-batch pending addition", () => {
  const first = { ...pages.incremental[0], added: [hold] };
  const result = prepareSync({
    ...incremental,
    pages: [first, pages.incremental[1]],
  });
  expect(result).toEqual(changes);
});

it("keeps override precedence through holds and respects rules without copying effective edits into provider data", () => {
  const row = {
    ...linked,
    merchant: "User label",
    categorySource: "override",
    categoryId: categoryIds.health,
    status: "pending",
  };
  const input = {
    ...incremental,
    existing: [{ row, externalId: "hold", suppressed: true }],
    rules: [{ ...rules[0], merchantKey: "costco" }],
  };
  const result = prepareSync(input);
  expect(result.upserts[0]).toMatchObject({
    categoryId: categoryIds.health,
    categorySource: "override",
    merchant: "Shell",
  });
  expect(result.upserts[1]).toMatchObject({
    categoryId: categoryIds.shopping,
    categorySource: "rule",
  });
  expect(result.replacements).toEqual(changes.replacements);
  expect(result.suggestions).toEqual([]);
});

it("collapses replay and applies the latest modification only once", () => {
  const page = {
    ...initial,
    added: [purchase, purchase],
    modified: pages.incremental[0].modified,
    removed: ["void", "void"],
  };
  const input = {
    ...initialInput,
    pages: [page],
    existing: [{ ...existing, suppressed: true }],
  };
  const result = prepareSync(input);
  expect(result.upserts).toEqual([changes.upserts[1]]);
  expect(result.removed).toEqual(["void"]);
  expect(result.suggestions).toEqual([]);
  expect(
    prepareSync({ ...input, pages: [{ ...page, removed: ["purchase"] }] })
      .upserts,
  ).toEqual([]);
});

it("keeps distinct purchases, suggests a visible match only on an established account and avoids self matches", () => {
  const extra = { ...purchase, externalId: "another" };
  const page = { ...initial, added: [purchase, extra] };
  const input = {
    ...initialInput,
    pages: [page],
    existing: [...initialInput.existing, existing],
  };
  const result = prepareSync(input);
  expect(result.upserts).toHaveLength(2);
  expect(result.suggestions).toEqual([
    { externalId: extra.externalId, duplicateOfId: manual.id },
  ]);
  expect(
    prepareSync({
      ...input,
      existing: [existing, { ...initialInput.existing[0], suppressed: true }],
    }).suggestions,
  ).toEqual([]);
  expect(prepareSync(initialInput).upserts).toHaveLength(3);
  expect(prepareSync(initialInput).suggestions).toEqual([]);
});

it("matches normalized same-account overlaps across sources without removing repeated purchases", () => {
  const candidate = { ...linked, merchant: "  COSTCO POS #42  " };
  const changes = [
    { accountId: ownerGraphs[1].accounts[0].id },
    { date: "2025-02-03" },
    { merchant: "Other" },
    { amountCents: -1 },
  ];
  expect(
    findDuplicates(
      [
        linked,
        candidate,
        manual,
        ...changes.map((change) => ({ ...candidate, ...change })),
      ],
      [manual],
    ),
  ).toEqual([
    { index: 0, duplicateOfId: manual.id },
    { index: 1, duplicateOfId: manual.id },
  ]);
});

it("blocks conflicting posted removals and replay that would regress a posted identity", () => {
  const [first, last] = pages.incremental;
  expect(() =>
    prepareSync({
      ...incremental,
      pages: [first, { ...last, removed: ["posted"] }],
    }),
  ).toThrow("review");
  expect(() =>
    prepareSync({
      ...initialInput,
      existing: [{ ...existing, externalId: hold.externalId }],
    }),
  ).toThrow("review");
});

it("fails closed on unsupported money, inaccessible accounts and ambiguous identities", () => {
  for (const added of [
    [unsupported],
    [{ ...hold, externalAccountId: "unknown" }],
    [{ ...hold, amountCents: 0 }],
    [purchase, { ...purchase, merchant: "Other" }],
    [{ ...hold, pendingExternalId: "hold" }],
    [
      hold,
      {
        ...purchase,
        pendingExternalId: "hold",
        externalAccountId: "account-1",
      },
    ],
    [
      hold,
      { ...purchase, pendingExternalId: "hold" },
      { ...purchase, externalId: "another", pendingExternalId: "hold" },
    ],
  ]) {
    expect(() =>
      prepareSync({ ...initialInput, pages: [{ ...initial, added }] }),
    ).toThrow("review");
  }
  expect(() =>
    prepareSync({ ...initialInput, existing: [existing, existing] }),
  ).toThrow("review");
});
