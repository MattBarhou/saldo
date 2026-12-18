import { useEffect, useState, useCallback, useRef } from "react";
import { usePathname } from "next/navigation";
import { banking, bankingError, syncing } from "@/components/accounts/banking";

function fingerprint(banks) {
  return JSON.stringify(
    banks
      .map(({ id, status, sync, lastSyncedAt, retainHistory }) => [
        id,
        sync.revision,
        lastSyncedAt,
        status === "disconnected",
        retainHistory,
      ])
      .sort(),
  );
}

// One sequential loop per authenticated Ledger, including while viewing reports.
export function watchBanks({ publish, commit, fail, previous }) {
  const controller = new AbortController();
  const { signal } = controller;
  let timer;
  let delay = 1500;
  async function check(banks) {
    try {
      let reload = !banks;
      if (banks) {
        for (const bank of banks) {
          if (bank.status === "disconnecting") {
            reload = true;
            continue;
          }
          if (bank.status === "disconnected" || !syncing(bank.sync)) continue;
          const progress = await banking.progress(bank.id, signal);
          if (signal.aborted) return;
          if (
            progress.revision !== bank.sync.revision ||
            !syncing(progress) ||
            progress.issue !== bank.sync.issue
          )
            reload = true;
          else
            banks = banks.map((b) =>
              b.id === bank.id ? { ...b, sync: progress } : b,
            );
        }
      }
      if (reload) banks = await banking.list(signal);
      if (signal.aborted) return;
      const stamp = fingerprint(banks);
      if (previous.current !== stamp) {
        const accounts = await banking.accounts(signal);
        if (signal.aborted) return;
        commit(accounts);
        previous.current = stamp;
      }
      publish(banks);
      if (
        banks.some(
          (b) =>
            (b.status === "disconnecting" && b.sync.phase !== "failed") ||
            (b.status !== "disconnected" && syncing(b.sync)),
        )
      ) {
        timer = setTimeout(() => check(banks), delay);
        delay = Math.min(delay * 2, 15000);
      }
    } catch (error) {
      if (!signal.aborted) fail(bankingError(error));
    }
  }
  timer = setTimeout(() => check(), 0);
  return () => {
    controller.abort();
    clearTimeout(timer);
  };
}

export function useBanking(setAccounts, refresh, enabled) {
  const path = usePathname();
  const previous = useRef("[]");
  const [state, setState] = useState({ banks: null });
  const [generation, recheck] = useState(0);
  const reload = useCallback(() => {
    setState((old) => ({ ...old, checking: true }));
    recheck((n) => n + 1);
  }, []);
  useEffect(() => {
    if (!enabled || path === "/accounts/oauth") return;
    window.addEventListener("focus", reload);
    return () => window.removeEventListener("focus", reload);
  }, [reload, enabled, path]);
  // Webhooks and historical imports can finish after active polling stops.
  useEffect(() => {
    if (!enabled || path === "/accounts/oauth" || state.checking || state.error)
      return;
    const banks = state.banks;
    if (
      !banks?.some((b) => b.status === "active") ||
      banks.some((b) => b.status === "disconnecting" || syncing(b.sync))
    )
      return;
    const timer = setTimeout(reload, 60000);
    return () => clearTimeout(timer);
  }, [state, enabled, path, reload]);
  useEffect(() => {
    if (!enabled || path === "/accounts/oauth") return;
    return watchBanks({
      previous,
      publish: (banks) => setState({ banks }),
      fail: (error) => setState((old) => ({ ...old, error, checking: false })),
      commit: (accounts) => {
        setAccounts(accounts);
        refresh((n) => n + 1);
      },
    });
  }, [generation, path, setAccounts, refresh, enabled]);
  return { ...state, reload };
}
