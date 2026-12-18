import { ArrowUpDown, ArrowDown, ArrowUp } from "lucide-react";
import {
  useTable,
  tableFeatures,
  rowSortingFeature,
  rowPaginationFeature,
  columnFilteringFeature,
} from "@tanstack/react-table";
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from "@/components/ui/table";
import { useLedger } from "./ledger";
import { RowDetails } from "./editor";
import { displayDate, labels, money } from "./format";

const features = tableFeatures({
  rowSortingFeature,
  rowPaginationFeature,
  columnFilteringFeature,
});
const columns = Object.entries({
  merchant: "Merchant",
  categoryId: "Category",
  accountId: "Account",
  date: "Date",
  amountCents: "Amount",
}).map(([accessorKey, header]) => ({ accessorKey, header }));
const visibility = {
  categoryId: "hidden lg:table-cell",
  accountId: "hidden xl:table-cell",
  date: "hidden sm:table-cell",
  amountCents: "text-right",
};
export function Rows({ result, query, onSort }) {
  const { accounts, categories } = useLedger();
  const table = useTable({
    features,
    columns,
    data: result.items,
    getRowId: (row) => row.id,
    manualSorting: true,
    manualPagination: true,
    manualFiltering: true,
    rowCount: result.total,
    state: {
      pagination: { pageIndex: result.page - 1, pageSize: result.pageSize },
      sorting: [{ id: query.sort ?? "date", desc: query.direction !== "asc" }],
      columnFilters: ["categoryId", "accountId"]
        .filter((id) => query[id])
        .map((id) => ({ id, value: query[id] })),
    },
  });
  return (
    <Table className="w-full table-fixed sm:table-auto">
      <TableHeader>
        {table.getHeaderGroups().map((group) => (
          <TableRow key={group.id}>
            {group.headers.map((header) => {
              const id = header.column.id;
              const sortable =
                onSort && ["merchant", "date", "amountCents"].includes(id);
              const sorted = header.column.getIsSorted();
              const Icon =
                sorted === "asc"
                  ? ArrowUp
                  : sorted === "desc"
                    ? ArrowDown
                    : ArrowUpDown;
              return (
                <TableHead
                  key={id}
                  className={visibility[id]}
                  aria-sort={
                    sortable && sorted
                      ? sorted === "asc"
                        ? "ascending"
                        : "descending"
                      : undefined
                  }
                >
                  {sortable ? (
                    <button
                      className="inline-flex min-h-11 items-center gap-1"
                      onClick={() => onSort(id)}
                    >
                      {header.column.columnDef.header}
                      <Icon />
                    </button>
                  ) : (
                    header.column.columnDef.header
                  )}
                </TableHead>
              );
            })}
          </TableRow>
        ))}
      </TableHeader>
      <TableBody>
        {table.getRowModel().rows.map(({ original: row }) => {
          const category = categories.find((c) => c.id === row.categoryId);
          return (
            <TableRow key={row.id} className="relative">
              <TableCell className="max-w-60 whitespace-normal wrap-anywhere">
                <RowDetails row={row} category={category.name}>
                  {row.merchant}
                  <span className="block text-xs text-muted-foreground lg:hidden">
                    {category.name}
                    <span className="sm:hidden">
                      {" "}
                      · {displayDate(row.date)}
                    </span>
                  </span>
                  {row.duplicateOfId && (
                    <span className="block text-xs text-(--warning)">
                      Possible duplicate
                    </span>
                  )}
                  {row.status === "pending" && (
                    <span className="block text-xs text-(--warning)">
                      Pending
                    </span>
                  )}
                  {!["expense", "income"].includes(row.kind) &&
                    row.merchant.toLowerCase() !==
                      labels[row.kind].toLowerCase() && (
                      <span className="block text-xs text-muted-foreground">
                        {labels[row.kind]}
                      </span>
                    )}
                </RowDetails>
              </TableCell>
              <TableCell className={visibility.categoryId}>
                <span
                  className="mr-2 inline-block size-2 rounded-full"
                  style={{ background: "var(--" + category.colorKey + ")" }}
                />
                {category.name}
              </TableCell>
              <TableCell
                className={visibility.accountId + " max-w-48 truncate"}
              >
                {accounts.find((a) => a.id === row.accountId)?.name}
              </TableCell>
              <TableCell className={visibility.date + " text-muted-foreground"}>
                {displayDate(row.date)}
              </TableCell>
              <TableCell
                className={
                  "text-right font-medium whitespace-normal wrap-anywhere " +
                  (row.kind === "income" ? "text-primary" : "")
                }
              >
                {row.amountCents > 0 ? "+" : ""}
                {money(row.amountCents)}
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
