import "server-only";
import { PrepareSyncInput, PreparedSync } from "@/contracts/banking-private";
import { duplicateIndex } from "@/finance/ledger/duplicates";
import { categorize, normalizeMerchant } from "@/finance/ledger/merchants";
import { fail } from "@/finance/plaid/failures";

function indexExisting(existing) {
  const byId = new Map();
  for (const entry of existing) {
    if (entry.externalId === null) continue;
    if (byId.has(entry.externalId) || entry.row.source !== "plaid") fail();
    byId.set(entry.externalId, entry.row);
  }
  return byId;
}

// Collect the whole delta before interpreting removals. A pending removal and
// the corresponding posted addition often arrive on different pages.
function collect(pages, accounts) {
  const allowed = new Set(accounts.map((account) => account.externalId));
  if (allowed.size !== accounts.length) fail();
  const writes = new Map();
  const removed = new Set();
  const cursors = new Set();
  for (const page of pages) {
    if (cursors.has(page.nextCursor) || (page.hasMore && !page.nextCursor))
      fail();
    cursors.add(page.nextCursor);
    for (const id of page.removed) removed.add(id);
  }
  // Added identities first, then apply each successive modification in order.
  for (const group of ["added", "modified"]) {
    for (const page of pages) {
      for (const row of page[group]) {
        const {
          externalId: id,
          externalAccountId: account,
          pendingExternalId: pending,
        } = row;
        const prior = writes.get(id);
        if (
          !allowed.has(account) ||
          (pending && (pending === id || row.status !== "posted"))
        )
          fail();
        if (prior) {
          if (
            prior.externalAccountId !== account ||
            (prior.pendingExternalId &&
              pending &&
              prior.pendingExternalId !== pending) ||
            (prior.status === "posted" && row.status === "pending")
          )
            fail();
          if (
            group === "added" &&
            JSON.stringify(prior) !== JSON.stringify(row)
          )
            fail();
          row.pendingExternalId ??= prior.pendingExternalId;
        }
        writes.set(id, row);
      }
    }
  }
  return { writes, removed };
}

function linkReplacements(writes, removed, existing) {
  const pairs = new Map();
  for (const row of writes.values()) {
    const { pendingExternalId: pendingId, externalId: postedId } = row;
    if (!pendingId) continue;
    const hold = writes.get(pendingId);
    const previous = existing.get(pendingId);
    const current = existing.get(postedId);
    if (
      pairs.has(pendingId) ||
      removed.has(postedId) ||
      (hold &&
        (hold.status !== "pending" ||
          hold.externalAccountId !== row.externalAccountId)) ||
      (previous && current && previous.id !== current.id) ||
      (previous && previous.status !== "pending" && previous.id !== current?.id)
    )
      fail();
    pairs.set(pendingId, postedId);
  }
  const replacements = [];
  for (const [pendingId, postedId] of pairs) {
    writes.delete(pendingId);
    removed.delete(pendingId);
    replacements.push({ pendingId, postedId });
  }
  return replacements;
}

function reconcile({ pages, accounts, existing, categories, rules }) {
  const byId = indexExisting(existing);
  const { writes, removed } = collect(pages, accounts);
  const replacements = linkReplacements(writes, removed, byId);
  const locals = new Map();
  const external = new Map();
  for (const row of writes.values()) {
    const prior = byId.get(row.externalId) ?? byId.get(row.pendingExternalId);
    if (!prior) continue;
    if (prior.status === "posted" && row.status === "pending") fail();
    const id = row.externalAccountId;
    if (
      (locals.has(id) && locals.get(id) !== prior.accountId) ||
      (external.has(prior.accountId) && external.get(prior.accountId) !== id)
    )
      fail();
    locals.set(id, prior.accountId);
    external.set(prior.accountId, id);
  }
  const retired = new Set(replacements.map((pair) => pair.pendingId));
  const match = duplicateIndex(
    existing
      .filter(
        (entry) =>
          !entry.suppressed &&
          !removed.has(entry.externalId) &&
          !writes.has(entry.externalId) &&
          !retired.has(entry.externalId),
      )
      .map((entry) => entry.row),
  );

  const upserts = [];
  const suggestions = [];
  for (const row of writes.values()) {
    if (removed.has(row.externalId)) continue;
    const prior = byId.get(row.externalId) ?? byId.get(row.pendingExternalId);
    const override =
      prior?.categorySource === "override" ? prior.categoryId : null;
    const { key, display } = normalizeMerchant(row.merchant);
    upserts.push({
      ...row,
      merchant: display,
      merchantKey: key,
      ...categorize(key, rules, row.providerKey, override, categories),
    });
    // A6 carries no local UUID on ProviderAccount. Only an existing identity
    // can establish this mapping here. B5 can run findDuplicates after resolution.
    const accountId = locals.get(row.externalAccountId);
    if (!prior && accountId) {
      const duplicateOfId = match({ ...row, accountId });
      if (duplicateOfId)
        suggestions.push({ externalId: row.externalId, duplicateOfId });
    }
  }
  const { history, nextCursor } = pages.at(-1);
  return PreparedSync.parse({
    upserts,
    removed: [...removed],
    replacements,
    suggestions,
    history,
    nextCursor,
  });
}

/** @type {import("@/contracts/banking-private").PrepareSync} */
export function prepareSync(input) {
  try {
    return reconcile(PrepareSyncInput.parse(input));
  } catch {
    fail();
  }
}
