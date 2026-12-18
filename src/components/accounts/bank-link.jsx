"use client";
import { useEffect, useRef, useState, Component } from "react";
import { useRouter } from "next/navigation";
import { usePlaidLink } from "react-plaid-link";
import { Landmark, LoaderCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
  DialogTrigger,
  DialogClose,
} from "@/components/ui/dialog";
import { useLedger } from "@/components/transactions/ledger";
import { banking, bankingError, linkCompletion } from "./banking";

const failed =
  "Couldn’t complete Plaid Link. Check your connection and try again.";
class LinkBoundary extends Component {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    this.props.onFailure();
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

function Launcher({ attempt, receivedRedirectUri, finish }) {
  const opened = useRef(false);
  const { ready, open, error } = usePlaidLink({
    token: attempt.linkToken,
    receivedRedirectUri,
    onSuccess: (publicToken) => finish("success", publicToken),
    onExit: (err) => finish(err ? "failed" : "cancel"),
  });
  useEffect(() => {
    if (error) finish("failed");
    else if (ready && !opened.current) {
      opened.current = true;
      try {
        open();
      } catch {
        finish("failed");
      }
    } else if (!ready) {
      const timer = setTimeout(() => finish("failed"), 30000);
      return () => clearTimeout(timer);
    }
  }, [ready, open, error, finish]);
  return null;
}

export function Consent({ bank, busy, start }) {
  const [open, setOpen] = useState(false);
  const trigger = useRef(null);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button ref={trigger} disabled={busy}>
          {!bank && <Landmark />}
          {bank ? "Reconnect" : "Connect bank"}
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md sm:p-6">
        <DialogTitle className="pr-10 text-lg wrap-anywhere">
          {bank ? "Reconnect " + bank.institution : "Connect your bank"}
        </DialogTitle>
        <DialogDescription>
          Use Plaid to share account details, balances and up to two years of
          transaction history with Saldo. Sign in through Plaid or your bank.
        </DialogDescription>
        <p>
          Only supported CAD chequing, savings and credit card accounts can
          sync. If your bank or account isn’t listed, you can add it manually.
        </p>
        <details>
          <summary className="cursor-pointer py-3 font-medium text-primary">
            How Saldo retains your data
          </summary>
          Saldo keeps synced transactions and your edits while connected.
          Disconnecting clears balances once access is revoked. History is
          deleted unless you choose to keep it. You can delete retained history
          later.
        </details>
        <div className="flex flex-wrap justify-end gap-2">
          <DialogClose asChild>
            <Button variant="outline">Cancel</Button>
          </DialogClose>
          <Button
            disabled={busy}
            onClick={() => {
              setOpen(false);
              start(bank?.id, trigger.current);
            }}
          >
            Continue to Plaid
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// Mount for one attempt only. Never serialize Link state across redirects.
export function BankLink({ connectionId, resume = false, done }) {
  const {
    banking: { reload },
  } = useLedger();
  const [session, setSession] = useState(null);
  const [canRetry, setCanRetry] = useState(false);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState("");
  const settled = useRef(false);
  const alive = useRef(false);
  const retry = useRef(null);
  useEffect(() => {
    alive.current = true;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const uri = resume ? window.location.href : undefined;
        if (resume) {
          window.history.replaceState(null, "", "/accounts/oauth");
          if (!new URL(uri).searchParams.get("oauth_state_id"))
            throw new Error();
        }
        const attempt = await banking.issue(
          resume ? { resume: true } : connectionId ? { connectionId } : {},
          controller.signal,
        );
        if (controller.signal.aborted) return;
        if (Date.parse(attempt.expiration) <= Date.now()) throw new Error();
        if (!resume && attempt.connectionId !== (connectionId ?? null))
          throw new Error();
        setSession({ attempt, receivedRedirectUri: uri });
      } catch (err) {
        if (!controller.signal.aborted)
          setProblem(
            resume
              ? "This connection attempt could not be resumed. Return to Accounts to start again."
              : bankingError(err),
          );
      }
    }, 0);
    return () => {
      alive.current = false;
      controller.abort();
      clearTimeout(timer);
    };
  }, [connectionId, resume]);
  async function save() {
    const run = retry.current;
    if (!run) return;
    retry.current = null;
    setCanRetry(false);
    setProblem("");
    setSaving(true);
    try {
      await run();
      reload();
      if (alive.current) done("Bank linked.");
    } catch (err) {
      reload();
      if (!alive.current) return;
      if (
        !err?.code ||
        err.code === "INTERNAL" ||
        err.code === "RATE_LIMITED"
      ) {
        retry.current = run;
        setCanRetry(true);
      }
      setSaving(false);
      setProblem(bankingError(err));
    }
  }
  function finish(result, publicToken) {
    if (settled.current || !alive.current) return;
    settled.current = true;
    setSession(null);
    if (result === "cancel") return done("Connection cancelled.");
    if (result === "failed") return setProblem(failed);
    try {
      retry.current = linkCompletion(session.attempt, publicToken);
      save();
    } catch {
      setProblem(failed);
    }
  }
  if (problem)
    return (
      <div
        role="alert"
        className="panel flex flex-wrap items-center gap-3 text-sm"
      >
        <p className="flex-1 basis-60">{problem}</p>
        {/* Replays use the same in-memory key. */}
        {canRetry && <Button onClick={save}>Retry confirmation</Button>}
        <Button variant="outline" onClick={() => done("")}>
          {resume ? "Return to Accounts" : "Close"}
        </Button>
      </div>
    );
  return (
    <div className="panel flex flex-wrap items-center gap-3 text-sm">
      <LoaderCircle className="motion-safe:animate-spin" />
      <p role="status">
        {saving
          ? "Confirming connection…"
          : resume
            ? "Resuming Plaid…"
            : "Connecting with Plaid…"}
      </p>
      {!saving && (
        <Button variant="ghost" onClick={() => finish("cancel")}>
          Cancel
        </Button>
      )}
      {session && (
        <LinkBoundary onFailure={() => finish("failed")}>
          <Launcher {...session} finish={finish} />
        </LinkBoundary>
      )}
    </div>
  );
}

export function OAuthReturn() {
  const router = useRouter();
  return (
    <BankLink
      resume
      done={() => router.replace("/accounts", { scroll: false })}
    />
  );
}
