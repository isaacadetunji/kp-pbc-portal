/* Job allocation contract (migration 0016). Client safe. */
import type { BadgeVariant } from "./constants";

export type JobPhase = "planning" | "execution" | "finalisation";
export const JOB_PHASE: Record<JobPhase, string> = { planning: "Planning", execution: "Execution", finalisation: "Finalisation" };
export const JOB_PHASE_ORDER: JobPhase[] = ["planning", "execution", "finalisation"];
export type ReviewLevel = "lead" | "manager" | "eqcr" | "partner";
export const REVIEW_LEVEL: Record<ReviewLevel, { label: string; short: string }> = {
  lead: { label: "Team lead", short: "TL" }, manager: { label: "Manager", short: "M" }, eqcr: { label: "EQCR", short: "EQ" }, partner: { label: "Partner", short: "P" },
};
export const REVIEW_LEVEL_ORDER: ReviewLevel[] = ["lead", "manager", "eqcr", "partner"];
export type JobStatus = "not_started" | "in_progress" | "in_review" | "returned" | "complete";
export const JOB_STATUS: Record<JobStatus, { label: string; variant: BadgeVariant }> = {
  not_started: { label: "Not started", variant: "muted" }, in_progress: { label: "In progress", variant: "info" }, in_review: { label: "In review", variant: "review" },
  returned: { label: "Returned", variant: "warning" }, complete: { label: "Done", variant: "success" },
};
export interface JobReview {
  activity_id: string; level: ReviewLevel; position: number; status: "waiting" | "current" | "approved" | "returned" | "skipped";
  reviewer_id: string | null; due_at: string | null; decided_at: string | null; note: string | null;
}
export interface JobActivity {
  id: string; engagement_id: string; phase: JobPhase; code: string; title: string; levels: ReviewLevel[]; is_active: boolean; owner_id: string | null;
  planned_hours: number | null; actual_hours: number | null; starts_on: string | null; ends_on: string | null; status: JobStatus; sort_order: number;
}
export interface ActivityTemplate {
  id: string; unit_id: string; phase: JobPhase; code: string; title: string; default_hours: number | null; review_lead: boolean; review_manager: boolean;
  review_eqcr: boolean; review_partner: boolean; is_active: boolean; sort_order: number;
}
export interface JobSettings {
  notify_time: string; review_window_hours: number; review_gap_hours: number; work_start: string; work_end: string; auto_advance: boolean; require_actual_hours: boolean;
}
export const DEFAULT_JOB_SETTINGS: JobSettings = {
  notify_time: "16:30", review_window_hours: 48, review_gap_hours: 0, work_start: "08:00", work_end: "17:00", auto_advance: true, require_actual_hours: false,
};
export type MatrixRole = "member" | "lead" | "manager" | "eqcr" | "partner";
export const MATRIX_ROLES: { key: MatrixRole; label: string }[] = [
  { key: "member", label: "Member" }, { key: "lead", label: "Team lead" }, { key: "manager", label: "Manager" }, { key: "eqcr", label: "EQCR" }, { key: "partner", label: "Partner" },
];
export type MatrixEvent = "submissions" | "comments" | "events";
export const MATRIX_EVENTS: { key: MatrixEvent; label: string }[] = [
  { key: "submissions", label: "Client uploads or submits a document" }, { key: "comments", label: "Comment from the client" }, { key: "events", label: "Meeting or event" },
];
export type NotificationMatrix = Record<MatrixEvent, Record<MatrixRole, boolean>>;
const routine = { member: true, lead: true, manager: false, eqcr: false, partner: false };
export const DEFAULT_MATRIX: NotificationMatrix = {
  submissions: routine, comments: routine, events: { member: true, lead: true, manager: true, eqcr: true, partner: true },
};
/** Later layers win: built-in defaults, then the firm's, then the engagement's. */
export function mergeMatrix(...layers: (Partial<Record<MatrixEvent, Partial<Record<MatrixRole, boolean>>>> | null | undefined)[]): NotificationMatrix {
  return Object.fromEntries(MATRIX_EVENTS.map(({ key }) => [key, Object.assign({}, DEFAULT_MATRIX[key], ...layers.map((l) => l?.[key] ?? {}))])) as NotificationMatrix;
}
