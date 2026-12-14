"use client";
import { useState } from "react";
import { signIn, signOut } from "@/server/auth/browser";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { LogOut } from "lucide-react";

export function AuthForm({ logout = false }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(event) {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      const result = logout
        ? await signOut()
        : await signIn(Object.fromEntries(new FormData(event.currentTarget)));
      const code = result?.error?.code;
      if (!code || (logout && code === "AUTH_REQUIRED")) {
        try {
          localStorage.setItem("saldo.session", crypto.randomUUID());
        } catch {
          /* storage disabled */
        }
        window.location.replace(logout ? "/login" : "/");
        return;
      }
      setError(
        code === "AUTH_REQUIRED"
          ? "Check your email and password."
          : result.error.message,
      );
    } catch {
      setError("Authentication unavailable. Try again later.");
    }
    setBusy(false);
  }
  return (
    <form onSubmit={submit} className="grid gap-4">
      {!logout && (
        <>
          <label>
            Email
            <Input name="email" type="email" autoComplete="email" required />
          </label>
          <label>
            Password
            <Input
              name="password"
              type="password"
              autoComplete="current-password"
              required
            />
          </label>
        </>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <Button
        disabled={busy}
        variant={logout ? "ghost" : "default"}
        className={logout ? "nav-item" : ""}
        aria-label={logout ? "Sign out" : undefined}
        title={logout ? "Sign out" : undefined}
      >
        {logout ? (
          <>
            <LogOut />
            <span className="nav-label">Sign out</span>
          </>
        ) : busy ? (
          "Signing in…"
        ) : (
          "Sign in"
        )}
      </Button>
    </form>
  );
}
