import Link from "next/link";
import {
  BarChart,
  Bar,
  ResponsiveContainer,
  XAxis,
  YAxis,
  ReferenceLine,
} from "recharts";
import { ArrowUpRight } from "lucide-react";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { money } from "@/components/transactions/format";
import { useLedger } from "@/components/transactions/ledger";
import { usePeriod } from "@/components/shell/period";

function RankBar({ domain, item, color }) {
  return (
    <div
      aria-hidden="true"
      className="h-2 overflow-hidden rounded-full bg-muted"
    >
      <ResponsiveContainer width="100%" height="100%" minWidth={1}>
        <BarChart
          accessibilityLayer={false}
          layout="vertical"
          data={[item]}
          margin={{ left: 0, right: 0, top: 0, bottom: 0 }}
        >
          <XAxis hide type="number" domain={domain} />
          <YAxis hide type="category" />
          {domain[0] < 0 && <ReferenceLine x={0} stroke="var(--foreground)" />}
          <Bar
            dataKey="spendingCents"
            barSize={8}
            radius={4}
            fill={color}
            isAnimationActive={false}
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
export function Breakdown({ items, merchants = false }) {
  const { period } = usePeriod();
  const { categories, setMerchant } = useLedger();
  const amounts = items.map((item) => item.spendingCents);
  const domain = [Math.min(0, ...amounts), Math.max(0, ...amounts)];
  const title = merchants ? "Top merchants" : "Spending by category";
  return (
    <section
      className={"panel " + (merchants ? "lg:col-span-5" : "lg:col-span-7")}
    >
      <h2>{title}</h2>
      {!items.length ? (
        <p className="py-6 text-muted-foreground">No spending this period.</p>
      ) : (
        <table className="mt-3 w-full table-fixed text-sm" aria-label={title}>
          <tbody>
            {items.map((item, index) => {
              const category = categories.find((c) => c.id === item.categoryId);
              const label = item.merchant ?? category.name;
              const color = merchants
                ? "var(--spending)"
                : "var(--" + category.colorKey + ")";
              const href =
                "/transactions?period=" +
                period +
                (merchants ? "" : "&categoryId=" + item.categoryId);
              return (
                <tr key={label}>
                  <td className="p-0">
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Link
                          href={href}
                          onClick={() => setMerchant(item.merchant ?? "")}
                          className="group block rounded-lg py-2 hover:text-primary"
                        >
                          <div className="mb-1 flex items-center gap-2">
                            {merchants ? (
                              <span className="grid size-6 shrink-0 place-items-center rounded-full bg-muted text-xs text-muted-foreground">
                                {index + 1}
                              </span>
                            ) : (
                              <span
                                className="size-2 shrink-0 rounded-full"
                                style={{ background: color }}
                              />
                            )}
                            <span className="truncate">{label}</span>
                            <ArrowUpRight className="opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100" />
                            <span className="ml-auto font-medium">
                              {money(item.spendingCents)}
                            </span>
                          </div>
                          <RankBar item={item} domain={domain} color={color} />
                        </Link>
                      </TooltipTrigger>
                      <TooltipContent>
                        {label} · {money(item.spendingCents)} CAD
                      </TooltipContent>
                    </Tooltip>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </section>
  );
}
