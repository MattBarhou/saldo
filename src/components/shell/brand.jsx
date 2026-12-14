export function Brand() {
  return (
    <span className="flex items-center gap-2 text-2xl font-semibold tracking-tight">
      <svg
        aria-hidden="true"
        width="32"
        height="32"
        viewBox="0 0 32 32"
        className="shrink-0 text-primary"
      >
        <rect width="32" height="32" rx="10" fill="currentColor" />
        <path
          fill="var(--primary-foreground)"
          d="M7 15a8 8 0 0 1 8-8h10a8 8 0 0 1-8 8zm18 2a8 8 0 0 1-8 8H7a8 8 0 0 1 8-8z"
        />
      </svg>
      <span className="nav-label">Saldo</span>
    </span>
  );
}
