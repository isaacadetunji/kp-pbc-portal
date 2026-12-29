import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

/**
 * Status / priority / attribute pills: a tinted soft background, 12px semibold,
 * with a dot in front of a state (dot). One
 * tone per meaning, used app-wide (lib/constants.ts maps every status/priority/
 * stage to a variant):
 *   muted/neutral  not started, draft, archived, low
 *   info           submitted / provided (with the firm)
 *   review         under review, awaiting approval
 *   steel          Pre-execution stage (muted indigo: off the old yellow)
 *   brand          current stage in flight (Execution)
 *   success        accepted, received, complete
 *   warning        queried / action needed (muted amber)
 *   ochre          Important priority (muted brown-amber: never yellow)
 *   urgent         Urgent priority (burnt orange: more severe than Important)
 *   danger         critical, overdue (red)
 *   outline        attributes (Permanent / Current, N/A)
 * Soft background + dark text, each pair >= 5.6:1 (WCAG AA) in light and dark.
 */
const badgeVariants = cva(
  "inline-flex items-center justify-center gap-1 rounded-full border border-transparent px-2.5 py-0.5 text-xs leading-[18px] font-semibold whitespace-nowrap shrink-0 [&>svg]:size-3 [&>svg]:shrink-0",
  {
    variants: {
      variant: {
        default: "border-transparent bg-primary text-primary-foreground",
        secondary: "border-transparent bg-secondary text-secondary-foreground",
        outline: "border-border-strong bg-card text-muted-foreground",
        success: "bg-success-soft text-success",
        warning: "bg-warning-soft text-warning",
        danger: "bg-danger-soft text-danger",
        info: "bg-info-soft text-info",
        review: "bg-review-soft text-review",
        steel: "bg-steel-soft text-steel",
        ochre: "bg-ochre-soft text-ochre",
        urgent: "bg-urgent-soft text-urgent",
        brand: "bg-accent text-accent-foreground",
        muted: "bg-neutral-soft text-neutral",
      },
    },
    defaultVariants: { variant: "default" },
  },
);

function Badge({ className, variant, dot, children, ...props }: React.ComponentProps<"span"> & VariantProps<typeof badgeVariants> & { dot?: boolean }) {
  return <span data-slot="badge" className={cn(badgeVariants({ variant }), className)} {...props}>{dot ? <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-current" /> : null}{children}</span>;
}
export { Badge, badgeVariants };
