import * as React from "react";
import { cn } from "@/lib/utils";

/** `cards` turns each row into a card on phones: mark cells with `label` and `card`. */
function Table({ className, cards, ...props }: React.ComponentProps<"table"> & { cards?: boolean }) {
  return (
    <div className="relative w-full overflow-x-auto">
      <table className={cn("w-full caption-bottom text-sm tabular-nums", cards && "table-cards", className)} {...props} />
    </div>
  );
}
function TableHeader({ className, ...props }: React.ComponentProps<"thead">) {
  return <thead className={cn("bg-muted/60 [&_tr]:border-b [&_tr]:hover:bg-transparent", className)} {...props} />;
}
function TableBody({ className, ...props }: React.ComponentProps<"tbody">) {
  return <tbody className={cn("[&_tr:last-child]:border-0", className)} {...props} />;
}
function TableRow({ className, ...props }: React.ComponentProps<"tr">) {
  return <tr className={cn("border-b transition-colors hover:bg-accent/40 data-[state=selected]:bg-accent", className)} {...props} />;
}
function TableHead({ className, ...props }: React.ComponentProps<"th">) {
  return <th className={cn("h-10 px-3.5 text-left align-middle text-xs font-semibold text-muted-foreground whitespace-nowrap", className)} {...props} />;
}
function TableCell({ className, label, card, ...props }: React.ComponentProps<"td"> & { label?: string; card?: "title" | "corner" | "wide" | "skip" }) {
  return <td data-label={label} data-card={card} className={cn("px-3.5 py-3 align-middle", className)} {...props} />;
}
export { Table, TableHeader, TableBody, TableRow, TableHead, TableCell };
