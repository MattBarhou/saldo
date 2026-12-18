"use client";
import { useState, useEffect, useSyncExternalStore } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useTheme } from "next-themes";
import {
  LayoutDashboard,
  ArrowLeftRight,
  ChartNoAxesCombined,
  Wallet,
  Landmark,
  Settings,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  SunMoon,
} from "lucide-react";
import {
  Sheet,
  SheetContent,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import {
  Tooltip,
  TooltipTrigger,
  TooltipContent,
  TooltipProvider,
} from "@/components/ui/tooltip";
import { Button } from "@/components/ui/button";
import { Toaster } from "@/components/ui/sonner";
import { Period } from "@/contracts/common";
import { Brand } from "./brand";
import { AuthForm } from "./auth";
import { usePreference, PeriodContext, months, usePeriod } from "./period";

const routes = [
  ["/", "Dashboard", LayoutDashboard],
  ["/transactions", "Transactions", ArrowLeftRight],
  ["/analytics", "Analytics", ChartNoAxesCombined],
  ["/budgets", "Budgets", Wallet],
  ["/accounts", "Accounts", Landmark],
  ["/settings", "Settings", Settings],
];
const subscribe = () => () => {};
export function ThemeChoice() {
  const { theme, setTheme } = useTheme();
  const mounted = useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
  return (
    <label title="Theme" className="nav-item relative">
      <SunMoon />
      <span className="nav-label">Theme</span>
      <select
        aria-label="Theme"
        disabled={!mounted}
        className="ml-auto capitalize"
        value={mounted ? theme : "system"}
        onChange={(e) => setTheme(e.target.value)}
      >
        {["system", "light", "dark"].map((t) => (
          <option key={t} value={t}>
            {t}
          </option>
        ))}
      </select>
    </label>
  );
}
function Navigation({ close, toggle, compact }) {
  const path = usePathname();
  const { period } = usePeriod();
  return (
    <div
      className={
        "flex h-full flex-col gap-1 overflow-y-auto px-3 pt-5 " +
        (process.env.NODE_ENV === "development" ? "pb-16" : "pb-5")
      }
    >
      <div className="brand-row mb-6 flex min-h-11 items-center justify-between px-2">
        <Brand />
        {toggle && (
          <Button
            variant="ghost"
            className="hidden lg:flex"
            aria-label={compact ? "Expand sidebar" : "Collapse sidebar"}
            aria-expanded={!compact}
            onClick={toggle}
          >
            {compact ? <PanelLeftOpen /> : <PanelLeftClose />}
          </Button>
        )}
      </div>
      {routes.map(([href, title, Icon]) => {
        const item = (
          <span className="nav-item">
            <Icon />
            <span className="nav-label">{title}</span>
          </span>
        );
        const later = href === "/budgets" || href === "/analytics";
        return (
          <div
            key={href}
            className={href === "/settings" ? "mt-auto border-t pt-4" : ""}
          >
            <Tooltip open={close ? false : undefined}>
              <TooltipTrigger asChild>
                {later ? (
                  <span
                    aria-label={title + " coming soon"}
                    role="link"
                    aria-disabled="true"
                    className="block rounded-lg text-muted-foreground"
                  >
                    {item}
                  </span>
                ) : (
                  <Link
                    href={href + "?period=" + period}
                    onClick={close}
                    aria-label={title}
                    aria-current={href === path ? "page" : undefined}
                    className="block rounded-lg"
                  >
                    {item}
                  </Link>
                )}
              </TooltipTrigger>
              <TooltipContent side="right">
                {title}
                {later ? " · Coming soon" : ""}
              </TooltipContent>
            </Tooltip>
          </div>
        );
      })}
      <ThemeChoice />
      <AuthForm logout />
    </div>
  );
}
function Header({ title, report }) {
  const { period, changePeriod, today } = usePeriod();
  const year = period.slice(0, 4);
  const current = Number(today.slice(0, 4));
  const years = [
    ...new Set([
      year,
      ...Array.from({ length: current - 1999 }, (_, i) => String(current - i)),
    ]),
  ]
    .sort()
    .reverse();
  return (
    <header className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex items-center gap-3">
        <h1>{title}</h1>
        {report && (
          <span className="rounded-full border bg-card px-2 py-1 text-xs font-medium text-muted-foreground">
            CAD
          </span>
        )}
      </div>
      {report && (
        <div className="flex flex-col gap-2 sm:flex-row">
          <select
            aria-label="Year"
            value={year}
            onChange={(e) => changePeriod(e.target.value + period.slice(4))}
          >
            {years.map((y) => (
              <option key={y}>{y}</option>
            ))}
          </select>
          <select
            aria-label="Month"
            value={Number(period.slice(5))}
            onChange={(e) =>
              changePeriod(
                year +
                  (e.target.value === "0"
                    ? ""
                    : "-" + e.target.value.padStart(2, "0")),
              )
            }
          >
            {months.map((m, i) => (
              <option key={m} value={i}>
                {m}
              </option>
            ))}
          </select>
        </div>
      )}
    </header>
  );
}
export function Shell({ children, today }) {
  const [open, setOpen] = useState(false);
  const [rail, setRail] = usePreference("saldo.rail");
  const [saved, persist] = usePreference("saldo.period");
  const path = usePathname();
  const params = useSearchParams();
  const period =
    Period.safeParse(params.get("period")).data ??
    Period.safeParse(saved).data ??
    today.slice(0, 7);
  useEffect(() => {
    if (params.has("period") && period !== saved) persist(period);
  }, [period, saved, persist, params]);
  function changePeriod(value) {
    const query = new URLSearchParams(params);
    query.set("period", value);
    query.delete("page");
    window.history.pushState(null, "", "?" + query);
  }
  return (
    <PeriodContext.Provider value={{ today, period, changePeriod }}>
      <TooltipProvider delayDuration={400}>
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:fixed focus:z-50 focus:bg-card focus:p-4"
        >
          Skip to content
        </a>
        <div className="workspace" data-rail={rail === "1"}>
          <nav
            aria-label="Main"
            className="rail sticky top-0 hidden h-dvh border-r bg-sidebar md:block"
          >
            <Navigation
              compact={rail === "1"}
              toggle={() => setRail(rail === "1" ? "0" : "1")}
            />
          </nav>
          <div className="min-w-0">
            <div className="flex items-center gap-3 border-b bg-card p-3 md:hidden">
              <Sheet open={open} onOpenChange={setOpen}>
                <SheetTrigger asChild>
                  <Button variant="ghost" aria-label="Open navigation">
                    <Menu />
                  </Button>
                </SheetTrigger>
                <SheetContent
                  onOpenAutoFocus={(event) => {
                    event.preventDefault();
                    event.target.querySelector("a")?.focus();
                  }}
                  side="left"
                  aria-describedby={undefined}
                >
                  <SheetTitle className="sr-only">Navigation</SheetTitle>
                  <nav className="h-full">
                    <Navigation close={() => setOpen(false)} />
                  </nav>
                </SheetContent>
              </Sheet>
              <Brand />
            </div>
            <main
              id="main"
              tabIndex={-1}
              className="mx-auto grid max-w-[1440px] gap-8 px-4 py-6 sm:px-5 md:px-6 xl:p-8"
            >
              <Header
                title={
                  path === "/accounts/oauth"
                    ? "Return to Accounts"
                    : routes.find(([href]) => href === path)?.[1]
                }
                report={path === "/" || path === "/transactions"}
              />
              {children}
            </main>
          </div>
        </div>
        <Toaster />
      </TooltipProvider>
    </PeriodContext.Provider>
  );
}
