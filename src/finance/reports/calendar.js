import { Instant, Period, REPORTING_TIMEZONE } from "@/contracts/common";

const toronto = new Intl.DateTimeFormat("en-CA", {
  timeZone: REPORTING_TIMEZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** Resolve an explicit UTC instant. Statement dates already use local dates. */
export function reportingDate(instant) {
  return toronto.format(new Date(Instant.parse(instant)));
}

/** Calendar bounds for ISO date-only strings. A null end covers through 9999. */
export function calendarWindow(period) {
  const [year, month] = Period.parse(period).split("-");
  const prior = String(Number(year) - 1).padStart(4, "0");
  const next = String(Number(year) + 1).padStart(4, "0");
  const nextMonth = String(Number(month) + 1).padStart(2, "0");
  const lastMonth = String(Number(month) - 1).padStart(2, "0");
  const crossesYear = !month || month === "12";
  const previousPeriod = !month
    ? prior
    : month === "01"
      ? prior + "-12"
      : year + "-" + lastMonth;
  return {
    start: year + "-" + (month ?? "01") + "-01",
    endExclusive: crossesYear
      ? year === "9999"
        ? null
        : next + "-01-01"
      : year + "-" + nextMonth + "-01",
    previousPeriod: previousPeriod.startsWith("0000") ? null : previousPeriod,
  };
}
