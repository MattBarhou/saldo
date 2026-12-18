import "server-only";
import {
  Claim,
  ProviderItem,
  ProviderPage,
  PrepareSyncInput,
  SyncBatch,
  WorkerResult,
  AdapterFailure,
} from "@/contracts/banking-private";
import { SyncResult } from "@/contracts/banking";
import { bankingRuntime } from "./runtime";
import { snapshotFor } from "./snapshot";
import { identity, seal, unseal } from "./crypto";

function issue(error) {
  const parsed = AdapterFailure.safeParse(
    error?.code ?? error?.message ?? error,
  );
  return parsed.success ? parsed.data : "unavailable";
}

/** Only complete prepared batches reach this transaction. */
export async function applySync(claim, batch, bank = bankingRuntime()) {
  const q = Claim.parse(claim);
  if (q.environment !== bank.environment) throw new Error("review");
  return SyncResult.parse(
    await bank.rpc("apply", { q, batch: SyncBatch.parse(batch) }),
  );
}

async function collectPages(adapter, client, token, start, renew) {
  let cursor = start,
    count = 0;
  const pages = [];
  for (;;) {
    await renew();
    const page = ProviderPage.parse(
      await adapter.syncPage(client, token, cursor),
    );
    count += page.added.length + page.modified.length + page.removed.length;
    if (
      count > 20000 ||
      pages.length >= 100 ||
      (page.hasMore && cursor === page.nextCursor)
    )
      throw new Error("review");
    pages.push(page);
    if (!page.hasMore) return pages;
    cursor = page.nextCursor;
  }
}

async function synchronize(bank, record, q, token, renew) {
  const { adapter, client, prepareSync } = bank.provider();
  const item = ProviderItem.parse(await adapter.getItem(client, token));
  if (
    item.itemId !== record.itemId ||
    item.institutionId !== record.institutionId
  )
    throw new Error("review");
  if (item.issue) throw new Error(item.issue);
  let pages;
  for (let i = 0; i < 3; i++) {
    try {
      pages = await collectPages(adapter, client, token, q.cursor, renew);
      break;
    } catch (error) {
      if (issue(error) !== "RESTART_SYNC" || i === 2) throw error;
    }
  }
  await renew();
  const snapshot = await snapshotFor(adapter, client, token);
  if (!snapshot.accounts.length) throw new Error("unsupported");
  const included = new Set(snapshot.accounts.map((a) => a.externalId));
  const excluded = new Set(snapshot.unsupportedIds);
  function supported(row) {
    if (excluded.has(row.externalAccountId)) return false;
    if (!included.has(row.externalAccountId)) throw new Error("review");
    return true;
  }
  for (const page of pages) {
    page.added = page.added.filter(supported);
    page.modified = page.modified.filter(supported);
  }
  const { existing, categories } = await bank.rpc("job", { q, op: "read" });
  const input = PrepareSyncInput.parse({
    pages,
    accounts: snapshot.accounts,
    existing,
    categories,
    rules: [],
  });
  const changes = prepareSync(input);
  if (
    changes.nextCursor !== pages.at(-1).nextCursor ||
    changes.history !== pages.at(-1).history
  )
    throw new Error("review");
  await renew();
  return applySync(q, { snapshot, changes }, bank);
}

async function processClaim(bank, record) {
  const q = Claim.parse(record.claim);
  if (q.environment !== bank.environment) throw new Error("review");
  const job = (op, p = {}) => bank.rpc("job", { q, op, p });
  const started = Date.now();
  async function renew(p = {}) {
    if (Date.now() - started > 120000) throw new Error("unavailable");
    await job("renew", p);
  }
  try {
    const binding = identity(q, record.itemId);
    const token = unseal(bank.ring, binding, record.envelope);
    const rotation =
      record.envelope.version === bank.ring.version
        ? {}
        : { envelope: seal(bank.ring, binding, token) };
    await renew(rotation);
    if (record.revoke) {
      const { adapter, client } = bank.provider();
      await adapter.removeItem(client, token);
      await job("revoked");
    } else await synchronize(bank, record, q, token, renew);
  } catch (error) {
    const code = issue(error);
    const reason = ["reauth", "consent", "unsupported", "review"].includes(code)
      ? code
      : error?.message === "VALIDATION" || error?.name === "ZodError"
        ? "review"
        : "unavailable";
    await job("fail", { issue: record.revoke ? "revocation" : reason });
  }
}

/** Short scheduled drain. Postgres owns all retries and lease recovery. */
export async function runDueJobs(bank = bankingRuntime()) {
  bank.provider();
  const start = Date.now();
  let processed = 0;
  while (processed < 5 && Date.now() - start < 20000) {
    const record = await bank.rpc("claim", { env: bank.environment });
    if (!record) break;
    await processClaim(bank, record);
    processed++;
  }
  return WorkerResult.parse({ processed });
}
