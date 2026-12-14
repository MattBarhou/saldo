"use client";
import { useState } from "react";
import { LoginInput, LoginResponse } from "@/contracts/common";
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
      const body = logout
        ? undefined
        : JSON.stringify(
            LoginInput.parse(
              Object.fromEntries(new FormData(event.currentTarget)),
            ),
          );
      const res = await fetch(logout ? "/api/auth/logout" : "/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
        cache: "no-store",
      });
      if (
        logout
          ? res.status === 204
          : res.ok && LoginResponse.parse(await res.json()).data.authenticated
      ) {
        window.location.replace(logout ? "/login" : "/");
        return;
      }
      setError(
        res.status === 401
          ? "Check your email and password."
          : "Authentication unavailable. Try again later.",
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
