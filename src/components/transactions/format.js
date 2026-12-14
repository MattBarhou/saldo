import { DEFAULT_CURRENCY } from "@/contracts/common";

const cad = new Intl.NumberFormat("en-CA", {
  style: "currency",
  currency: DEFAULT_CURRENCY,
});
export function decimal(value) {
  const digits = String(Math.abs(value)).padStart(3, "0");
  return (value < 0 ? "-" : "") + digits.slice(0, -2) + "." + digits.slice(-2);
}
export function money(value) {
  return cad.format(decimal(value));
}
export function rate(value) {
  return value === null ? "—" : decimal(value) + "%";
}
export const labels = {
  expense: "Expense",
  refund: "Refund",
  transfer: "Transfer",
  cardPayment: "Card payment",
  income: "Income",
};
export function displayDate(date) {
  return new Date(date + "T00:00:00Z").toLocaleDateString("en-CA", {
    timeZone: "UTC",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}
