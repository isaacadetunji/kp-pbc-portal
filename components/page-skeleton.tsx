import { Skeleton } from "@/components/ui/skeleton";

/** Shown the moment a link is clicked, shaped like the page that is coming. */
export function PageSkeleton({ kind = "table" }: { kind?: "table" | "cards" | "form" | "calendar" | "engagement" }) {
  return (
    <div className="space-y-5" data-loading role="status" aria-label="Loading">
      <div className="space-y-2"><Skeleton className="h-8 w-56" /><Skeleton className="h-4 w-80 max-w-full" /></div>
      {kind === "cards" ? <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-28 rounded-xl" />)}</div> : <Skeleton className="h-10 w-full max-w-xl" />}
      {kind === "engagement" ? <Skeleton className="h-36 rounded-xl" /> : null}
      {kind === "form" ? <Skeleton className="h-96 max-w-3xl rounded-xl" /> : (
        <div className="overflow-hidden rounded-xl border bg-card">
          <div className="h-10 border-b bg-muted/60" />
          {Array.from({ length: kind === "calendar" ? 6 : 7 }, (_, i) => (
            <div key={i} className="flex items-center gap-6 border-b px-4 py-4 last:border-0"><Skeleton className="h-4 w-44" /><Skeleton className={kind === "calendar" ? "h-6 flex-1" : "h-4 flex-1"} />{kind === "calendar" ? null : <Skeleton className="h-5 w-20 rounded-full" />}</div>
          ))}
        </div>
      )}
    </div>
  );
}
