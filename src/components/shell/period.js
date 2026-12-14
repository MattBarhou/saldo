"use client";
import { createContext, useContext, useSyncExternalStore } from "react";
export const PeriodContext = createContext(null);
export function usePeriod() {
  return useContext(PeriodContext);
}
export const months = [
  "All year",
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];
export function periodName(period) {
  return period.length === 4
    ? period
    : months[Number(period.slice(5))] + " " + period.slice(0, 4);
}
function subscribe(change) {
  window.addEventListener("storage", change);
  return () => window.removeEventListener("storage", change);
}
export function usePreference(key) {
  const value = useSyncExternalStore(
    subscribe,
    () => {
      try {
        return localStorage.getItem(key);
      } catch {
        return null;
      }
    },
    () => null,
  );
  return [
    value,
    (next) => {
      try {
        localStorage.setItem(key, next);
        window.dispatchEvent(new Event("storage"));
      } catch {
        /* Browser storage disabled */
      }
    },
  ];
}
