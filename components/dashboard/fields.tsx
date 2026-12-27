"use client";
import * as React from "react";
import { TriangleAlert } from "lucide-react";
import { Label } from "@/components/ui/label";
import { fmtDate } from "@/lib/dates";
import { STAFF_LEVEL, type Availability, type StaffPerson } from "@/lib/planning";
import { cn, initials } from "@/lib/utils";

/** Native select in the app's input style: fast for long lists and on phones. */
export function NativeSelect({ className, ...props }: React.ComponentProps<"select">) {
  return (
    <select
      className={cn("h-9 w-full rounded-md border border-input bg-card px-2.5 text-sm shadow-xs hover:border-border-strong focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/40 focus-visible:outline-none disabled:opacity-60", className)}
      {...props}
    />
  );
}

export function Field({ label, htmlFor, hint, children, className }: { label: string; htmlFor: string; hint?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("space-y-1.5", className)}>
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
      {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

/** "On leave 20 Jan to 24 Jan", or nothing when the person is free. */
export function LeaveWarning({ a, name }: { a?: Availability; name?: string }) {
  if (!a?.leave_from || !a.leave_to) return null;
  return (
    <span className="flex items-start gap-1.5 text-xs font-medium text-warning">
      <TriangleAlert className="mt-px size-3.5 shrink-0" aria-hidden />
      <span>{name ? `${name} is on leave` : "On leave"} {fmtDate(a.leave_from, "d MMM")} to {fmtDate(a.leave_to, "d MMM yyyy")}</span>
    </span>
  );
}

export function PersonSelect({
  id, label, people, value, onChange, exclude = [], availability, placeholder = "Not assigned", disabled, required,
}: {
  id: string; label: string; people: StaffPerson[]; value: string; onChange: (v: string) => void; exclude?: string[];
  availability?: Map<string, Availability>; placeholder?: string; disabled?: boolean; required?: boolean;
}) {
  const a = availability?.get(value);
  return (
    <Field label={label} htmlFor={id}>
      <NativeSelect id={id} value={value} onChange={(e) => onChange(e.target.value)} disabled={disabled} required={required}>
        <option value="">{placeholder}</option>
        {people.map((p) => (
          <option key={p.id} value={p.id} disabled={exclude.includes(p.id) && p.id !== value}>
            {p.full_name || p.email}{p.staff_level ? ` · ${STAFF_LEVEL[p.staff_level]}` : ""}{availability?.get(p.id)?.leave_from ? " · on leave" : ""}
          </option>
        ))}
      </NativeSelect>
      <LeaveWarning a={a} />
    </Field>
  );
}

/** Tick list of team members, with leave and workload next to each name. */
export function MemberPicker({
  label, people, value, onChange, exclude, availability, disabled,
}: {
  label: string; people: StaffPerson[]; value: string[]; onChange: (v: string[]) => void; exclude: string[];
  availability?: Map<string, Availability>; disabled?: boolean;
}) {
  return (
    <fieldset className="space-y-1.5" disabled={disabled}>
      <legend className="text-sm font-medium">{label}</legend>
      <ul className="max-h-52 divide-y overflow-y-auto rounded-md border">
        {people.filter((p) => !exclude.includes(p.id)).map((p) => {
          const a = availability?.get(p.id);
          return (
            <li key={p.id}>
              <label className="flex cursor-pointer items-center gap-3 px-3 py-2 text-sm hover:bg-accent/40">
                <input type="checkbox" className="size-4 accent-[var(--primary)]" checked={value.includes(p.id)}
                  onChange={(e) => onChange(e.target.checked ? [...value, p.id] : value.filter((x) => x !== p.id))} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{p.full_name || p.email}</span>
                  <span className="block text-xs text-muted-foreground">
                    {[p.staff_level ? STAFF_LEVEL[p.staff_level] : null, a ? `${a.live_engagements} live` : null].filter(Boolean).join(" · ")}
                  </span>
                </span>
                <LeaveWarning a={a} />
              </label>
            </li>
          );
        })}
      </ul>
    </fieldset>
  );
}

export function Avatars({ people, max = 4 }: { people: { id: string; full_name: string }[]; max?: number }) {
  if (!people.length) return <span className="text-muted-foreground">None</span>;
  return (
    <span className="flex items-center -space-x-1.5">
      {people.slice(0, max).map((p) => (
        <span key={p.id} title={p.full_name} className="grid size-7 place-items-center rounded-full bg-primary text-[10px] font-semibold text-primary-foreground ring-2 ring-card">
          <span aria-hidden>{initials(p.full_name)}</span><span className="sr-only">{p.full_name}</span>
        </span>
      ))}
      {people.length > max ? <span className="pl-3 text-xs text-muted-foreground">+{people.length - max}</span> : null}
    </span>
  );
}

export function EmptyState({ children }: { children: React.ReactNode }) {
  return <div className="rounded-xl border border-dashed border-border-strong bg-card p-10 text-center text-sm text-muted-foreground">{children}</div>;
}
