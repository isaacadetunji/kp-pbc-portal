/* Dashboard (planning) contract shared by server and client code. No server
   imports. The database (migration 0015) enforces every rule. */
import type { BadgeVariant } from "./constants";
import type { EngagementStatus } from "./types";

export type StaffLevel = "partner" | "manager" | "team_lead" | "team_member" | "associate_one";
export const STAFF_LEVEL: Record<StaffLevel, string> = {
  partner: "Partner", manager: "Manager", team_lead: "Team lead", team_member: "Team member", associate_one: "Associate 1",
};
export const STAFF_LEVEL_ORDER: StaffLevel[] = ["partner", "manager", "team_lead", "team_member", "associate_one"];

export interface Unit { id: string; code: string; name: string; is_active: boolean; sort_order: number }
export interface Industry { id: string; name: string; is_active: boolean; sort_order: number }
export interface StaffPerson {
  id: string; full_name: string; email: string; job_title: string | null; staff_level: StaffLevel | null; app_role: string;
}
export interface Availability { user_id: string; leave_from: string | null; leave_to: string | null; live_engagements: number }
export interface ReusableTeam { id: string; name: string; lead_id: string; member_ids: string[]; is_active: boolean }

/** A checklist in the library: by unit, and optionally for one industry. */
export interface ChecklistTemplateItem {
  id: string; code: string; title: string; description: string | null; folder: string; is_critical: boolean;
  priority: "low" | "normal" | "important" | "urgent"; file_class: "permanent" | "current"; sort_order: number;
}
export interface ChecklistTemplate { id: string; unit_id: string; industry_id: string | null; name: string; is_active: boolean; items: ChecklistTemplateItem[] }

export type FeeStatus = "not_invoiced" | "invoiced" | "part_paid" | "paid";
export type FileStatus = "not_started" | "draft" | "in_review" | "signed_off";
export type QcStatus = "not_required" | "pending" | "in_review" | "cleared";
type Labels<K extends string> = Record<K, { label: string; variant: BadgeVariant }>;
export const FEE_STATUS: Labels<FeeStatus> = {
  not_invoiced: { label: "Not invoiced", variant: "muted" }, invoiced: { label: "Invoiced", variant: "info" },
  part_paid: { label: "Part paid", variant: "warning" }, paid: { label: "Paid", variant: "success" },
};
export const FILE_STATUS: Labels<FileStatus> = {
  not_started: { label: "Not started", variant: "muted" }, draft: { label: "Draft", variant: "info" },
  in_review: { label: "In review", variant: "review" }, signed_off: { label: "Signed off", variant: "success" },
};
export const QC_STATUS: Labels<QcStatus> = {
  not_required: { label: "Not applicable", variant: "outline" }, pending: { label: "Not started", variant: "muted" },
  in_review: { label: "In review", variant: "review" }, cleared: { label: "Completed", variant: "success" },
};

/** One row of v_engagement_register. Plan fields are null when the reader may not see the plan. */
export interface RegisterRow {
  id: string; code: string; name: string; status: EngagementStatus; unit_id: string; client_id: string; client_name: string; is_pie: boolean;
  type_name: string; fy: number; period_start: string | null; period_end: string; planned_start: string | null; planned_end: string | null;
  report_due: string | null; locked_at: string | null; lead_id: string; fee: number | null; fee_status: FeeStatus | null; payment_date: string | null;
  file_status: FileStatus | null; qc_status: QcStatus | null; eqcr_id: string | null; on_hold: boolean; status_comment: string | null;
  work_year: number; work_half: 1 | 2; work_quarter: number; rolled_over: boolean;
}

export const FIELD_PERMISSIONS = [
  { key: "partner", label: "Partner on the engagement" },
  { key: "manager", label: "Manager on the engagement" },
  { key: "eqcr", label: "EQCR reviewer" },
  { key: "team", label: "Team lead and team members" },
  { key: "dates_fees", label: "Start date, end date and fee" },
  { key: "status", label: "Engagement status and comment" },
  { key: "fee_status", label: "Fee status and payment date" },
  { key: "file_status", label: "File status" },
  { key: "qc_status", label: "QC and EQCR status" },
  { key: "lock", label: "Lock a completed engagement" },
] as const;
export type EngagementField = (typeof FIELD_PERMISSIONS)[number]["key"];
export type FieldMinimum = "admin" | "partner" | "manager" | "lead" | "member";
export const FIELD_MINIMUM: Record<FieldMinimum, string> = {
  admin: "Admin only", partner: "Partner and admin", manager: "Manager and above", lead: "Team lead and above", member: "Anyone on the engagement",
};
/** Same as public.default_field_permissions() */
export const DEFAULT_FIELD_PERMISSIONS: Record<EngagementField, FieldMinimum> = {
  partner: "admin", manager: "admin", eqcr: "admin", team: "lead", dates_fees: "member", status: "lead",
  fee_status: "member", file_status: "member", qc_status: "lead", lock: "admin",
};

export const fmtMoney = (n: number | null | undefined) => (n === null || n === undefined ? "Not set" : `₦${Number(n).toLocaleString("en-NG", { maximumFractionDigits: 2 })}`);
export const shortName = (name: string) => {
  const p = name.trim().split(/\s+/);
  return p.length > 1 ? `${p[0]![0]}. ${p.slice(1).join(" ")}` : name;
};
/** Work past its end or report date, still open and not suspended. */
export const isAtRisk = (r: Pick<RegisterRow, "status" | "on_hold" | "planned_end" | "report_due">, today: string) =>
  !["completed", "archived"].includes(r.status) && !r.on_hold && Boolean((r.planned_end && r.planned_end < today) || (r.report_due && r.report_due < today));
