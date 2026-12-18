import { vi } from "vitest";

import * as provider from "@/contracts/banking-private";
import { lifecycle, link, snapshot, pages, delivery } from "./banking";

if (process.env.NODE_ENV !== "test")
  throw new Error("Banking doubles are test-only");

export function adapterDouble(sequence = pages.initial) {
  const syncPage = vi.fn().mockRejectedValue(new Error("No recorded page"));
  for (const page of sequence)
    syncPage.mockResolvedValueOnce(provider.ProviderPage.parse(page));
  return {
    createClient: vi.fn(() => ({})),
    createLinkToken: vi.fn().mockResolvedValue(
      provider.ProviderLink.parse({
        linkToken: link.linkToken,
        expiration: link.expiration,
      }),
    ),
    exchangeToken: vi.fn().mockResolvedValue(
      provider.ProviderExchange.parse({
        accessToken: "synthetic-only",
        itemId: delivery.item_id,
      }),
    ),
    getItem: vi.fn().mockResolvedValue(
      provider.ProviderItem.parse({
        itemId: delivery.item_id,
        institutionId: "sample",
        issue: null,
      }),
    ),
    getInstitution: vi.fn().mockResolvedValue(
      provider.ProviderInstitution.parse({
        name: lifecycle.active.institution,
        transactionsSupported: true,
      }),
    ),
    listAccounts: vi
      .fn()
      .mockResolvedValue(provider.AccountSnapshot.parse(snapshot)),
    syncPage,
    getVerificationKey: vi
      .fn()
      .mockRejectedValue(
        new Error("Supply a synthetic verification key in B5 tests"),
      ),
    removeItem: vi.fn().mockResolvedValue(undefined),
  };
}
