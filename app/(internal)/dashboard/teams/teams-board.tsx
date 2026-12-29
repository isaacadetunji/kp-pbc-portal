"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2, Pencil, Plus } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { Avatars, EmptyState, Field, MemberPicker, PersonSelect } from "@/components/dashboard/fields";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { createClient } from "@/lib/supabase/client";
import type { ReusableTeam, StaffPerson, Unit } from "@/lib/planning";
import { friendlyError } from "@/lib/utils";

export function TeamsBoard({ teams, staff, unit, canPlan }: { teams: ReusableTeam[]; staff: StaffPerson[]; unit: Unit; canPlan: boolean }) {
  const [edit, setEdit] = useState<ReusableTeam | "new" | null>(null);
  const person = new Map(staff.map((s) => [s.id, s]));
  return (
    <div className="space-y-5">
      <PageHeader title="Teams" description="Ready-made teams, so an engagement can be staffed in one pick instead of name by name."
        actions={canPlan ? <Button onClick={() => setEdit("new")}><Plus /> Build team</Button> : null} />
      {teams.length === 0 ? <EmptyState>{canPlan ? "No teams yet. Build one with a team lead and members." : "No teams have been built for this unit yet."}</EmptyState> : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {teams.map((t) => {
            const people = [t.lead_id, ...t.member_ids].map((id) => person.get(id)).filter((p): p is StaffPerson => Boolean(p));
            return (
              <Card key={t.id}>
                <CardContent className="space-y-4">
                  <div className="flex items-start justify-between gap-3">
                    <div><h2 className="text-base font-semibold">{t.name}</h2><p className="text-sm text-muted-foreground">Lead: {person.get(t.lead_id)?.full_name ?? "Former staff"}</p></div>
                    {canPlan ? <Button size="icon-sm" variant="ghost" onClick={() => setEdit(t)} aria-label={`Edit ${t.name}`}><Pencil /></Button> : null}
                  </div>
                  <Avatars people={people} max={6} />
                  <p className="text-xs text-muted-foreground">{people.length} {people.length === 1 ? "person" : "people"}</p>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
      {edit ? <TeamDialog key={edit === "new" ? "new" : edit.id} team={edit === "new" ? null : edit} staff={staff} unit={unit} onClose={() => setEdit(null)} /> : null}
    </div>
  );
}

function TeamDialog({ team, staff, unit, onClose }: { team: ReusableTeam | null; staff: StaffPerson[]; unit: Unit; onClose: () => void }) {
  const router = useRouter();
  const [name, setName] = useState(team?.name ?? "");
  const [lead, setLead] = useState(team?.lead_id ?? "");
  const [members, setMembers] = useState(team?.member_ids ?? []);
  const [busy, setBusy] = useState(false);
  const leadFirst = staff.find((s) => s.id === lead)?.full_name.split(" ")[0];

  async function write(row: Record<string, unknown>, done: string) {
    setBusy(true);
    const db = createClient();
    const { error } = team ? await db.from("teams").update(row).eq("id", team.id) : await db.from("teams").insert({ ...row, unit_id: unit.id });
    setBusy(false);
    if (error) return toast.error(/teams_name_uq/.test(error.message) ? "A team with this name already exists." : friendlyError(error));
    toast.success(done);
    onClose();
    router.refresh();
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle>{team ? "Edit team" : "Build team"}</DialogTitle><DialogDescription>Leave the name blank to call it after the team lead.</DialogDescription></DialogHeader>
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void write({ name: name.trim() || `Team ${leadFirst}`, lead_id: lead, member_ids: members }, "Team saved"); }}>
          <PersonSelect id="tm-lead" label="Team lead" people={staff} value={lead} onChange={(v) => { setLead(v); setMembers((m) => m.filter((x) => x !== v)); }} placeholder="Choose the team lead" required />
          <Field label="Team name" htmlFor="tm-name"><Input id="tm-name" value={name} onChange={(e) => setName(e.target.value)} placeholder={leadFirst ? `Team ${leadFirst}` : "Team 1"} maxLength={80} /></Field>
          <MemberPicker label="Members" people={staff} value={members} onChange={setMembers} exclude={[lead]} />
          <DialogFooter>
            {team ? <Button type="button" variant="ghost" className="text-destructive sm:mr-auto" disabled={busy} onClick={() => write({ is_active: false }, "Team removed. Engagements already staffed are unchanged.")}>Remove team</Button> : null}
            <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={busy || !lead}>{busy ? <Loader2 className="animate-spin" /> : null} Save team</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
