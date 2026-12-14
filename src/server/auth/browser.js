"use client";

import { LoginInput, LoginResponse } from "@/contracts/common";
import { ErrorResponse } from "@/contracts/errors";

/** Same-origin browser client. After success navigate with location.replace. */
export async function signIn(input) {
  const response = await fetch("/api/auth/login", {
    method: "POST",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(LoginInput.parse(input)),
  });
  const json = await response.json();
  return response.ok ? LoginResponse.parse(json) : ErrorResponse.parse(json);
}

/** Returns null on success or a safe error envelope on failure. */
export async function signOut() {
  const response = await fetch("/api/auth/logout", {
    method: "POST",
    credentials: "same-origin",
  });
  return response.status === 204
    ? null
    : ErrorResponse.parse(await response.json());
}
