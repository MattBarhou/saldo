import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { Ledger } from "./ledger";
import Loading from "@/app/(dashboard)/loading";
import { Summary } from "@/components/dashboard/summary";
import { getDashboard } from "../../../tests/fixtures/loaders";

describe("report states", () => {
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
