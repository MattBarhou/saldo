import { Id, Name } from "@/contracts/common";
import { Category, Rule } from "@/contracts/ledger";

/** Collapse whitespace and strip explicit terminal numbers, preserving brand case. */
export function normalizeMerchant(raw) {
  const display = Name.parse(raw)
    .replace(/\s+/gu, " ")
    .replace(/ (?:terminal|term|pos) #?\d+$/i, "");
  return { key: display.toLowerCase(), display };
}

/** Resolve an exact normalized key against one owner's rules and category graph. */
export function categorize(key, rules, providerKey, overrideId, categories) {
  const available = Category.array().parse(categories);
  const normalized = normalizeMerchant(key).key;
  const match = Rule.array()
    .parse(rules)
    .filter((rule) => rule.merchantKey === normalized)
    .sort((a, b) => b.priority - a.priority)[0];
  const provider = available.find((category) => category.key === providerKey);
  const fallback = available.find(
    (category) => category.key === "uncategorized",
  );
  const categoryId = Id.parse(
    overrideId ?? match?.categoryId ?? provider?.id ?? fallback?.id,
  );
  if (!available.some((category) => category.id === categoryId)) {
    throw new RangeError("Category outside ledger");
  }
  const categorySource = overrideId
    ? "override"
    : match
      ? "rule"
      : provider
        ? "provider"
        : "default";
  return { categoryId, categorySource };
}
