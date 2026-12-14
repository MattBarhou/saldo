import { Skeleton } from "@/components/ui/skeleton";
export default function Loading() {
  return (
    <div aria-busy="true" role="status" className="grid gap-6 p-6">
      <span className="sr-only">Loading Saldo</span>
      <Skeleton className="h-11 w-48" />
      <Skeleton className="h-40" />
      <div className="grid gap-6 sm:grid-cols-3">
        {[1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-36" />
        ))}
      </div>
      <Skeleton className="h-96" />
    </div>
  );
}
