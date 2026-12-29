"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowDown, ArrowUp, Plus } from "lucide-react";
import { NativeSelect } from "@/components/dashboard/fields";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { createClient } from "@/lib/supabase/client";
import { FIELD_MINIMUM, FIELD_PERMISSIONS, type EngagementField, type FieldMinimum, type Industry, type Unit } from "@/lib/planning";
import { friendlyError } from "@/lib/utils";

type Row = { id: string; name: string; is_active: boolean; sort_order: number; is_won?: boolean; code?: string };

export function DashboardSettings({ units, industries, stages, matrix }: { units: Unit[]; industries: Industry[]; stages: (Industry & { is_won: boolean })[]; matrix: Record<EngagementField, FieldMinimum> }) {
  const router = useRouter();
  const [m, setM] = useState(matrix);
  async function saveMatrix(next: typeof m) {
    setM(next);
    const { error } = await createClient().from("app_settings").upsert({ key: "engagement_field_permissions", value: next }, { onConflict: "key" });
    if (error) { setM(m); return toast.error(friendlyError(error)); }
    toast.success("Editing rule saved");
    router.refresh();
  }
  return (
    <div className="space-y-6">
      <Card>
        <CardHeader><CardTitle>Who can edit an engagement</CardTitle><CardDescription>Set per field. Admins with Dashboard planning can always edit everything in their units.</CardDescription></CardHeader>
        <CardContent>
          <ul className="divide-y rounded-lg border">
            {FIELD_PERMISSIONS.map((p) => (
              <li key={p.key} className="flex flex-col gap-2 px-4 py-2.5 sm:flex-row sm:items-center">
                <label htmlFor={`fp-${p.key}`} className="flex-1 text-sm font-medium">{p.label}</label>
                <NativeSelect id={`fp-${p.key}`} className="sm:w-60" value={m[p.key]} onChange={(e) => saveMatrix({ ...m, [p.key]: e.target.value as FieldMinimum })}>
                  {Object.entries(FIELD_MINIMUM).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </NativeSelect>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
      <ListCard table="units" title="Units" description="Switch a unit on when it is ready to use the platform. New staff join automatically only while one unit is on." rows={units} withCode />
      <ListCard table="proposal_stages" title="Proposal stages" description="A prospect that reaches a stage marked Client is added to the client list." rows={stages} withWon />
      <ListCard table="industries" title="Industries" description="Used on clients and prospects, and to pick the right checklist." rows={industries} />
    </div>
  );
}

function ListCard({ table, title, description, rows, withCode, withWon }: { table: "units" | "industries" | "proposal_stages"; title: string; description: string; rows: Row[]; withCode?: boolean; withWon?: boolean }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  async function run(p: PromiseLike<{ error: { message: string } | null }>, done?: string) {
    const { error } = await p;
    if (error) { toast.error(/duplicate key/.test(error.message) ? "That name or code is already used." : friendlyError(error)); return false; }
    if (done) toast.success(done);
    router.refresh();
    return true;
  }
  const db = () => createClient().from(table);
  async function swap(i: number, j: number) {
    const a = rows[i]!, b = rows[j]!;
    await db().update({ sort_order: b.sort_order }).eq("id", a.id);
    await run(db().update({ sort_order: a.sort_order }).eq("id", b.id));
  }
  return (
    <Card>
      <CardHeader><CardTitle>{title}</CardTitle><CardDescription>{description}</CardDescription></CardHeader>
      <CardContent className="space-y-4">
        <ul className="divide-y rounded-lg border">
          {rows.map((r, i) => (
            <li key={r.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
              <span className="flex"><Button size="icon-sm" variant="ghost" disabled={i === 0} onClick={() => swap(i, i - 1)} aria-label={`Move ${r.name} up`}><ArrowUp /></Button><Button size="icon-sm" variant="ghost" disabled={i === rows.length - 1} onClick={() => swap(i, i + 1)} aria-label={`Move ${r.name} down`}><ArrowDown /></Button></span>
              {withCode ? <Badge variant="outline" className="font-mono">{r.code}</Badge> : null}
              <Input key={r.name} className="h-8 min-w-40 flex-1" defaultValue={r.name} aria-label={`${title} name`} onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== r.name) void run(db().update({ name: v }).eq("id", r.id), "Renamed"); else e.target.value = r.name; }} />
              {withWon ? <label className="flex items-center gap-1.5 text-xs text-muted-foreground"><input type="checkbox" className="size-4 accent-[var(--primary)]" checked={r.is_won} onChange={(e) => run(db().update({ is_won: e.target.checked }).eq("id", r.id))} /> Client</label> : null}
              <Switch checked={r.is_active} onCheckedChange={(v) => run(db().update({ is_active: v }).eq("id", r.id), v ? `${r.name} is on` : `${r.name} is off`)} aria-label={`${r.name} active`} />
            </li>
          ))}
        </ul>
        <form className="flex flex-wrap gap-2" onSubmit={async (e) => {
          e.preventDefault();
          const sort_order = Math.max(0, ...rows.map((r) => r.sort_order)) + 10;
          const ok = await run(db().insert({ name: name.trim(), sort_order, ...(withCode ? { code: code.trim().toUpperCase() } : {}) }), "Added");
          if (ok) { setName(""); setCode(""); }
        }}>
          {withCode ? <Input className="w-24" value={code} onChange={(e) => setCode(e.target.value)} placeholder="Code" aria-label="Unit code" required pattern="[A-Za-z][A-Za-z0-9]{1,9}" title="2 to 10 letters or digits" /> : null}
          <Input className="min-w-40 flex-1" value={name} onChange={(e) => setName(e.target.value)} placeholder="Add a name" aria-label={`New ${title.toLowerCase()} name`} required minLength={2} maxLength={80} />
          <Button type="submit" variant="outline"><Plus /> Add</Button>
        </form>
      </CardContent>
    </Card>
  );
}
