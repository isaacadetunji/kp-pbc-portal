"use client";
import { MATRIX_EVENTS, MATRIX_ROLES, type NotificationMatrix } from "@/lib/jobs";

/** Who is told about what, by role. Reviews due are fixed on. */
export function MatrixTable({ value, onChange, disabled, idPrefix }: { value: NotificationMatrix; onChange: (m: NotificationMatrix) => void; disabled?: boolean; idPrefix: string }) {
  return (
    <div className="overflow-x-auto rounded-lg border">
      <table className="w-full min-w-[34rem] text-sm">
        <caption className="sr-only">Notifications by role</caption>
        <thead><tr className="border-b bg-muted/40 text-xs text-muted-foreground"><th scope="col" className="px-3 py-2 text-left font-semibold">Event</th>{MATRIX_ROLES.map((r) => <th key={r.key} scope="col" className="px-2 py-2 font-semibold">{r.label}</th>)}</tr></thead>
        <tbody className="divide-y">
          {MATRIX_EVENTS.map((e) => (
            <tr key={e.key}><th scope="row" className="px-3 py-2.5 text-left font-medium">{e.label}</th>
              {MATRIX_ROLES.map((r) => <td key={r.key} className="text-center"><input id={`${idPrefix}-${e.key}-${r.key}`} type="checkbox" className="size-4 accent-[var(--primary)]" disabled={disabled} aria-label={`${e.label}: ${r.label}`} checked={value[e.key][r.key]} onChange={(x) => onChange({ ...value, [e.key]: { ...value[e.key], [r.key]: x.target.checked } })} /></td>)}
            </tr>
          ))}
          <tr className="bg-muted/30"><th scope="row" className="px-3 py-2.5 text-left font-medium">Review due to me</th><td colSpan={5} className="px-3 text-center text-xs text-muted-foreground">Always on, in the app and by e-mail</td></tr>
        </tbody>
      </table>
    </div>
  );
}
