import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { Ledger } from "./ledger";
import Loading from "@/app/(dashboard)/loading";
import { Summary } from "@/components/dashboard/summary";
import { getDashboard } from "../../../tests/fixtures/loaders";
import { parseCents } from "@/finance/money";
import { decimal, money, rate } from "./format";

describe("report states", () => {
  it("retains exact cents and rejects fractional cents", () => {
    for (const value of [1, -1, 100, -4275, Number.MAX_SAFE_INTEGER])
      expect(parseCents(decimal(value))).toBe(value);
    expect(money(-4275)).toBe("-$42.75");
    expect(money(Number.MAX_SAFE_INTEGER)).toBe("$90,071,992,547,409.91");
    expect(rate(null)).toBe("—");
    expect(() => parseCents("12.345")).toThrow();
  });
  it("marks the loading region busy", () => {
    expect(renderToStaticMarkup(<Loading />)).toContain('aria-busy="true"');
  });
  it.each([
    ["FORBIDDEN", "Access denied"],
    ["INTERNAL", "Financial data unavailable"],
  ])("hides content and offers retry on %s", (error, message) => {
    const html = renderToStaticMarkup(
      <Ledger seed={{ error }}>Hidden ledger</Ledger>,
    );
    expect(html).toContain(message);
    expect(html).toContain("Retry");
    expect(html).not.toContain("Hidden ledger");
  });
  it("presents the recorded CAD figures with previous-period context", async () => {
    const report = await getDashboard({ period: "2025-01" });
    const html = renderToStaticMarkup(<Summary report={report} />);
    for (const text of [
      "$2,100.00",
      "$22,000.00",
      "58.00%",
      "December 2024",
      "-8.70%",
    ])
      expect(html).toContain(text);
  });
});
