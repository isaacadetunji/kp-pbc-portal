import Link from "next/link";
import { ArrowRight, CheckCircle2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { fmtDate, fmtDateTime } from "@/lib/dates";
import { JOB_PHASE, JOB_STATUS, REVIEW_LEVEL } from "@/lib/jobs";
import type { DueReview, WorkRow } from "@/lib/jobs-data";
import { cn } from "@/lib/utils";

const rowCls = "-mx-2 flex items-center gap-3 rounded-lg px-2 py-3 transition-colors hover:bg-accent/40";
const Nothing = ({ children }: { children: React.ReactNode }) => (
  <p className="flex items-center gap-2 py-6 text-sm text-muted-foreground"><CheckCircle2 className="size-4 text-success" aria-hidden /> {children}</p>
);

export function ReviewsDue({ rows, limit = 8 }: { rows: DueReview[]; limit?: number }) {
  if (!rows.length) return <Nothing>No reviews waiting on you.</Nothing>;
  return (
    <ul className="divide-y">
      {rows.slice(0, limit).map(({ activity: a, level, due_at }) => {
        const late = Boolean(due_at && Date.parse(due_at) < Date.now());
        return (
          <li key={a.id}>
            <Link href={`/dashboard/jobs/${a.engagement_id}?activity=${a.id}`} className={rowCls}>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">{a.title}, {a.engagements?.clients?.name}</span>
                <span className={cn("block text-xs", late ? "font-medium text-danger" : "text-muted-foreground")}>{JOB_PHASE[a.phase]}, {a.code}. {late ? "Was due" : "Due"} {fmtDateTime(due_at)}</span>
              </span>
              <Badge variant={late ? "danger" : "warning"}>{REVIEW_LEVEL[level].label} review</Badge>
              <ArrowRight className="size-4 text-muted-foreground" aria-hidden />
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

export function MyActivities({ rows, today, limit = 8 }: { rows: WorkRow[]; today: string; limit?: number }) {
  if (!rows.length) return <Nothing>No activities are assigned to you.</Nothing>;
  return (
    <ul className="divide-y">
      {rows.slice(0, limit).map((a) => (
        <li key={a.id}>
          <Link href={`/dashboard/jobs/${a.engagement_id}?activity=${a.id}`} className={rowCls}>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium">{a.title}, {a.engagements?.clients?.name}</span>
              <span className={cn("block text-xs", a.ends_on && a.ends_on < today ? "font-medium text-danger" : "text-muted-foreground")}>{a.code}. {a.ends_on ? `Last day ${fmtDate(a.ends_on)}` : "No days set"}</span>
            </span>
            <Badge variant={JOB_STATUS[a.status].variant}>{JOB_STATUS[a.status].label}</Badge>
            <ArrowRight className="size-4 text-muted-foreground" aria-hidden />
          </Link>
        </li>
      ))}
    </ul>
  );
}
