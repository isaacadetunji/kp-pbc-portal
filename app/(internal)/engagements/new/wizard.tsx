"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Building2, Check, ChevronLeft, ChevronRight, Loader2, Search, ShieldAlert, UserCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Field, LeaveWarning, MemberPicker, NativeSelect, PersonSelect } from "@/components/dashboard/fields";
import { useAvailability } from "@/components/dashboard/use-availability";
import { fmtMoney, type ChecklistTemplate, type ReusableTeam, type StaffPerson } from "@/lib/planning";
import { createClient } from "@/lib/supabase/client";
import { MONTHS } from "@/lib/constants";
import type { Client, ClientContact, EngagementType, MasterCategory, MasterItem } from "@/lib/types";
import { cn, friendlyError } from "@/lib/utils";

const STEPS = ["Client", "Scope & team", "Request list", "Review"];

function isoDate(y: number, m: number, d: number) {
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${y}-${String(m).padStart(2, "0")}-${String(Math.min(d, last)).padStart(2, "0")}`;
}

/** Most recent year end on or before today; start = day after previous year end. */
function defaultPeriod(c: Client | undefined, forYear?: number) {
  const m = c?.year_end_month ?? 12;
  const d = c?.year_end_day ?? 31;
  const now = new Date();
  let y = now.getFullYear();
  if (forYear) y = forYear;
  else if (isoDate(y, m, d) > now.toISOString().slice(0, 10)) y -= 1;
  const end = isoDate(y, m, d);
  const prev = new Date(`${isoDate(y - 1, m, d)}T00:00:00Z`);
  prev.setUTCDate(prev.getUTCDate() + 1);
  return { start: prev.toISOString().slice(0, 10), end };
}

export interface WizardAllocation {
  client_id: string; year: number; partner_id: string | null; manager_id: string | null; lead_id: string | null; member_ids: string[];
  fee: number | null; starts_on: string | null; ends_on: string | null;
}

export function NewEngagementWizard({
  me, initialClientId, initialYear, unitId, teams, allocations, clients, contacts, types, staff, categories, masterItems, templates,
}: {
  me: string; initialClientId?: string; initialYear?: number; unitId: string; teams: ReusableTeam[]; allocations: WizardAllocation[]; clients: Client[]; contacts: ClientContact[]; types: EngagementType[];
  staff: StaffPerson[]; categories: MasterCategory[]; masterItems: MasterItem[]; templates: ChecklistTemplate[];
}) {
  const router = useRouter();
  const [step, setStep] = useState(0);
  const [clientQ, setClientQ] = useState("");
  const [clientId, setClientId] = useState<string | undefined>(initialClientId);
  const [typeId, setTypeId] = useState(types[0]?.id ?? "");
  const client = clients.find((c) => c.id === clientId);
  const type = types.find((t) => t.id === typeId);
  const period = defaultPeriod(client, initialYear);
  const [start, setStart] = useState(period.start);
  const [end, setEnd] = useState(period.end);
  const [name, setName] = useState("");
  // The creator is not made lead or added to the team automatically.
  const [leadId, setLeadId] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [partnerId, setPartnerId] = useState("");
  const [managerId, setManagerId] = useState("");
  const [eqcrId, setEqcrId] = useState("");
  const [members, setMembers] = useState<string[]>([]);
  const [fee, setFee] = useState("");
  const [plannedEnd, setPlannedEnd] = useState("");
  const seats = [partnerId, managerId, leadId].filter(Boolean);
  const taken = (own: string, ...more: string[]) => [...seats, ...more].filter((x) => x && x !== own);
  const memberIds = members.filter((m) => !seats.includes(m) && m !== eqcrId);
  const meOnTeam = seats.includes(me) || memberIds.includes(me);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [proposedFor, setProposedFor] = useState<string | null>(null);
  /* "" is the master checklist, otherwise a checklist from the library */
  const [source, setSource] = useState("");
  const template = templates.find((t) => t.id === source);
  const [plannedStart, setPlannedStart] = useState("");
  const [docsDue, setDocsDue] = useState("");
  const [reportDue, setReportDue] = useState("");
  // Client access: every contact with a portal account is ticked by default
  const portalUsers = (cid?: string) => contacts.filter((c) => c.client_id === cid && c.user_id).map((c) => c.id);
  const [access, setAccess] = useState<Set<string>>(() => new Set(portalUsers(initialClientId)));
  const availability = useAvailability(unitId, plannedStart, plannedEnd);
  /* Allocation for this client and financial year fills the form once. */
  const allocation = allocations.find((x) => x.client_id === clientId && String(x.year) === end.slice(0, 4));
  const allocationKey = allocation ? `${allocation.client_id}-${allocation.year}` : "";
  useEffect(() => {
    if (!allocation) return;
    setPartnerId(allocation.partner_id ?? "");
    setManagerId(allocation.manager_id ?? "");
    setLeadId(allocation.lead_id ?? "");
    setMembers(allocation.member_ids);
    setFee(allocation.fee ? String(allocation.fee) : "");
    setPlannedStart(allocation.starts_on ?? "");
    setPlannedEnd(allocation.ends_on ?? "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allocationKey]);
  const away = [...seats, ...memberIds].map((id) => ({ id, a: availability.get(id) })).filter((x) => x.a?.leave_from);

  const filteredClients = useMemo(() => {
    const n = clientQ.trim().toLowerCase();
    return clients.filter((c) => !n || `${c.name} ${c.rc_number ?? ""} ${c.tin ?? ""} ${c.industry ?? ""}`.toLowerCase().includes(n)).slice(0, 50);
  }, [clientQ, clients]);

  const applicable = useMemo(
    () => masterItems.filter((m) => (m.master_item_engagement_types ?? []).some((x) => x.engagement_type_id === typeId)),
    [masterItems, typeId],
  );
  const groups = useMemo(() => {
    if (template) {
      const rows = template.items.map((i) => ({ id: i.id, code: i.code, title: i.title, folder: i.folder, is_critical: i.is_critical }));
      return [...new Set(rows.map((r) => r.folder))].map((f) => ({ key: f, name: f, items: rows.filter((r) => r.folder === f) }));
    }
    return categories
      .map((c) => ({
        key: c.id, name: c.name,
        items: masterItems.filter((m) => m.category_id === c.id).map((m) => ({ id: m.id, code: m.code, title: m.title, folder: m.default_folder, is_critical: m.is_critical })),
      }))
      .filter((g) => g.items.length > 0);
  }, [categories, masterItems, template]);

  function propose(id: string) {
    const t = templates.find((x) => x.id === id);
    setSource(id);
    setSelected(new Set(t ? t.items.map((i) => i.id) : applicable.map((m) => m.id)));
  }

  const defaultName = `${type?.name ?? ""} FY${end.slice(0, 4)}`;

  function pickClient(c: Client) {
    if (c.id !== clientId) setAccess(new Set(portalUsers(c.id)));
    setClientId(c.id);
    const p = defaultPeriod(c, initialYear);
    setStart(p.start);
    setEnd(p.end);
  }

  function goToList() {
    // Propose a list on the first visit, and again when the type or the client changes.
    // The library checklist for the client's industry wins over the master checklist.
    const key = `${typeId}|${clientId}`;
    if (proposedFor !== key) {
      const industry = (client as { industry_id?: string | null } | undefined)?.industry_id;
      propose((industry && templates.find((t) => t.industry_id === industry && t.items.length)?.id) || "");
      setProposedFor(key);
    }
    setStep(2);
  }

  async function create() {
    if (!client || !type) return;
    setBusy(true);
    const { data, error } = await createClient().rpc("create_engagement_from_checklist", {
      p: {
        client_id: client.id, engagement_type_id: type.id, name: name.trim() || defaultName, period_start: start, period_end: end,
        lead_id: leadId, eqcr_id: eqcrId, master_item_ids: template ? [] : [...selected], template_item_ids: template ? [...selected] : [], default_due_date: dueDate,
        team: [
          ...(partnerId ? [{ user_id: partnerId, team_role: "partner" }] : []),
          ...(managerId ? [{ user_id: managerId, team_role: "manager" }] : []),
          ...memberIds.map((user_id) => ({ user_id, team_role: "member" })),
        ],
        planned_start: plannedStart, planned_end: plannedEnd, documents_due: docsDue, report_due: reportDue, fee,
        client_contact_ids: [...access],
      },
    });
    if (error) {
      setBusy(false);
      return toast.error(friendlyError(error));
    }
    toast.success(
      access.size
        ? `Engagement created as a draft. ${access.size} client user${access.size === 1 ? "" : "s"} can see it as "Request in progress" until you release the list.`
        : "Engagement created as a draft. Customise the list, invite the client, then release it.",
    );
    router.push(`/engagements/${data}?tab=requests`);
    router.refresh();
  }

  const clientContacts = contacts.filter((c) => c.client_id === clientId);
  const datesInvalid = Boolean((docsDue && reportDue && reportDue < docsDue) || (plannedStart && plannedEnd && plannedEnd < plannedStart));
  const critical = groups.flatMap((g) => g.items).filter((m) => selected.has(m.id) && m.is_critical).length;

  return (
    <div className="space-y-6">
      <ol className="grid grid-cols-4 gap-2" aria-label="Steps">
        {STEPS.map((s, i) => (
          <li key={s} className="space-y-1.5">
            <div className={cn("h-1 rounded-full", i <= step ? "bg-primary" : "bg-muted")} />
            <div className={cn("text-xs font-medium", i === step ? "text-foreground" : "text-muted-foreground")} aria-current={i === step ? "step" : undefined}>
              {i + 1}. {s}
            </div>
          </li>
        ))}
      </ol>

      {step === 0 ? (
        <div className="grid gap-6 lg:grid-cols-[1fr_1fr]">
          <Card>
            <CardHeader>
              <CardTitle>Find the client</CardTitle>
              <CardDescription>Clients are synced from the firm&apos;s client database. Ask an administrator to sync if a client is missing.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="relative">
                <Search className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input autoFocus value={clientQ} onChange={(e) => setClientQ(e.target.value)} placeholder="Name, RC number or TIN" className="pl-9" />
              </div>
              <ul className="max-h-[420px] divide-y overflow-y-auto rounded-lg border">
                {filteredClients.map((c) => (
                  <li key={c.id}>
                    <button onClick={() => pickClient(c)} className={cn("flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-muted/40", c.id === clientId && "bg-accent")}>
                      <Building2 className="size-4 text-muted-foreground" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">{c.name}</span>
                        <span className="block text-xs text-muted-foreground">{[c.rc_number, c.industry].filter(Boolean).join(" · ")}</span>
                      </span>
                      {c.source === "manual" ? <Badge variant="warning">Manual</Badge> : null}
                      {c.id === clientId ? <Check className="size-4 text-primary" /> : null}
                    </button>
                  </li>
                ))}
                {filteredClients.length === 0 ? <li className="p-4 text-sm text-muted-foreground">No clients match.</li> : null}
              </ul>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Client details</CardTitle>
              <CardDescription>Auto-populated from the client database.</CardDescription>
            </CardHeader>
            <CardContent>
              {client ? (
                <dl className="grid grid-cols-[8rem_1fr] gap-x-4 gap-y-2 text-sm">
                  <dt className="text-muted-foreground">Name</dt><dd className="font-medium">{client.name}</dd>
                  <dt className="text-muted-foreground">RC number</dt><dd>{client.rc_number ?? "Not set"}</dd>
                  <dt className="text-muted-foreground">TIN</dt><dd>{client.tin ?? "Not set"}</dd>
                  <dt className="text-muted-foreground">Industry</dt><dd>{client.industry ?? "Not set"}</dd>
                  <dt className="text-muted-foreground">Nature of business</dt><dd>{client.nature_of_business ?? "Not set"}</dd>
                  <dt className="text-muted-foreground">Address</dt><dd>{client.address ?? "Not set"}</dd>
                  <dt className="text-muted-foreground">Year end</dt><dd>{client.year_end_month ? `${client.year_end_day} ${MONTHS[client.year_end_month - 1]}` : "Not set"}</dd>
                  <dt className="text-muted-foreground">Contacts</dt>
                  <dd className="space-y-1">
                    {clientContacts.length === 0 ? "Not set" : clientContacts.map((c) => (
                      <div key={c.id}>{c.full_name}{c.position ? `, ${c.position}` : ""} <span className="text-muted-foreground">({c.email})</span></div>
                    ))}
                  </dd>
                </dl>
              ) : (
                <p className="text-sm text-muted-foreground">Select a client to see their details.</p>
              )}
            </CardContent>
          </Card>
        </div>
      ) : null}

      {step === 1 ? (
        <Card>
          <CardHeader>
            <CardTitle>Scope & team</CardTitle>
            <CardDescription>{client?.name}</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-5 md:grid-cols-2">
            <div className="space-y-2">
              <Label>Engagement type</Label>
              <Select value={typeId} onValueChange={setTypeId}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{types.map((t) => <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="nm">Engagement name</Label>
              <Input id="nm" value={name} onChange={(e) => setName(e.target.value)} placeholder={defaultName} maxLength={160} />
              <p className="text-xs text-muted-foreground">The name is locked once created. Changing it later needs admin approval.</p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="ps">Financial year start</Label>
              <Input id="ps" type="date" value={start} onChange={(e) => setStart(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="pe">Year end</Label>
              <Input id="pe" type="date" value={end} onChange={(e) => setEnd(e.target.value)} required />
            </div>
            <Field label="Engagement fee (₦)" htmlFor="fee" hint={allocation ? "Filled in from the client allocation." : "Seen by the firm only."}>
              <Input id="fee" type="number" min={0} step="0.01" inputMode="decimal" value={fee} onChange={(e) => setFee(e.target.value)} />
            </Field>
            <div className="space-y-2">
              <Label htmlFor="dd">Default due date for items</Label>
              <Input id="dd" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
              <p className="text-xs text-muted-foreground">You can change due dates per item or in bulk later.</p>
            </div>
            <fieldset className="space-y-2 md:col-span-2">
              <legend className="text-sm font-medium">Planned dates</legend>
              <p className="text-xs text-muted-foreground">The end date stays inside the firm; the client sees the other dates on the calendar.</p>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="pl-start">Start date</Label>
                  <Input id="pl-start" type="date" value={plannedStart} onChange={(e) => setPlannedStart(e.target.value)} />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="pl-end">End date</Label>
                  <Input id="pl-end" type="date" min={plannedStart || undefined} value={plannedEnd} onChange={(e) => setPlannedEnd(e.target.value)} />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="pl-docs">Documents due</Label>
                  <Input id="pl-docs" type="date" value={docsDue} onChange={(e) => setDocsDue(e.target.value)} />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="pl-report">Report due</Label>
                  <Input id="pl-report" type="date" min={docsDue || undefined} value={reportDue} onChange={(e) => setReportDue(e.target.value)} aria-invalid={datesInvalid || undefined} />
                </div>
              </div>
              {datesInvalid ? <p className="text-xs text-destructive">The report due date can&apos;t be before the documents due date, and the end date can&apos;t be before the start.</p> : null}
            </fieldset>
            <fieldset className="space-y-4 md:col-span-2">
              <legend className="mb-2 text-sm font-medium">Engagement team</legend>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <Field label="Drop in a team" htmlFor="team-pick" hint="Fills in the team lead and members.">
                  <NativeSelect id="team-pick" value="" onChange={(e) => { const t = teams.find((x) => x.id === e.target.value); if (t) { setLeadId(t.lead_id); setMembers(t.member_ids); } }}>
                    <option value="">{teams.length ? "Choose a team" : "No teams built yet"}</option>
                    {teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                  </NativeSelect>
                </Field>
                <PersonSelect id="partner" label="Partner" people={staff} value={partnerId} onChange={setPartnerId} exclude={taken(partnerId, eqcrId)} availability={availability} />
                <PersonSelect id="manager" label="Manager" people={staff} value={managerId} onChange={setManagerId} exclude={taken(managerId, eqcrId)} availability={availability} />
                <PersonSelect id="lead" label="Team lead (required)" people={staff} value={leadId} onChange={setLeadId} exclude={taken(leadId, eqcrId)} availability={availability} placeholder="Choose the team lead" />
                <PersonSelect id="eqcr" label="EQCR reviewer" people={staff} value={eqcrId} onChange={setEqcrId} exclude={taken(eqcrId)} availability={availability} placeholder="Not required" />
              </div>
              <MemberPicker label="Team members" people={staff} value={memberIds} onChange={setMembers} exclude={[...seats, eqcrId]} availability={availability} />
              {!meOnTeam ? (
                <p className="text-xs text-muted-foreground">
                  You are not on this team. As the creator you can still open the engagement, but only the team works on it.
                </p>
              ) : null}
            </fieldset>
            <fieldset className="space-y-2 md:col-span-2">
              <legend className="flex items-center gap-2 text-sm font-medium"><UserCheck className="size-4 text-muted-foreground" /> Client access</legend>
              <p className="text-xs text-muted-foreground">
                Ticked client users see this engagement straight away as &quot;Request in progress&quot; (team and key dates only). They see the request list once it is approved and released.
              </p>
              {clientContacts.length === 0 ? (
                <p className="rounded-md border border-dashed p-3 text-sm text-muted-foreground">This client has no contacts yet. Invite client users from the engagement&apos;s Team tab.</p>
              ) : (
                <ul className="divide-y rounded-md border" aria-label="Client users">
                  {clientContacts.map((c) => (
                    <li key={c.id}>
                      <label className={cn("flex items-center gap-3 px-3 py-2", c.user_id ? "cursor-pointer hover:bg-muted/30" : "opacity-70")}>
                        <Checkbox
                          checked={access.has(c.id)}
                          disabled={!c.user_id}
                          onCheckedChange={(v) => setAccess((s) => { const n = new Set(s); if (v === true) n.add(c.id); else n.delete(c.id); return n; })}
                          aria-label={`Give ${c.full_name} access`}
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium">{c.full_name}{c.position ? <span className="font-normal text-muted-foreground"> · {c.position}</span> : null}</span>
                          <span className="block truncate text-xs text-muted-foreground">{c.email}</span>
                        </span>
                        {c.user_id ? <Badge variant="success">Portal user</Badge> : <Badge variant="muted">No account yet</Badge>}
                      </label>
                    </li>
                  ))}
                </ul>
              )}
              {clientContacts.some((c) => !c.user_id) ? (
                <p className="text-xs text-muted-foreground">Contacts without a portal account can be invited from the Team tab after creation.</p>
              ) : null}
            </fieldset>
          </CardContent>
        </Card>
      ) : null}

      {step === 2 ? (
        <Card>
          <CardHeader>
            <CardTitle>Proposed request list</CardTitle>
            <CardDescription>
              {selected.size} items selected ({critical} critical). {template ? "Everything in this checklist is selected" : `Items for ${type?.name} are selected`}; add or remove any. You can add custom items and folders after creation.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {templates.length ? (
              <Field label="Start from" htmlFor="list-source" hint={template ? "From the checklist library." : "The firm's standard list for this engagement type."} className="max-w-md">
                <NativeSelect id="list-source" value={source} onChange={(e) => propose(e.target.value)}>
                  <option value="">Master checklist</option>
                  {templates.map((t) => <option key={t.id} value={t.id} disabled={!t.items.length}>{t.name} ({t.items.length} items)</option>)}
                </NativeSelect>
              </Field>
            ) : null}
            {groups.map(({ key, name: groupName, items }) => {
              const ids = items.map((i) => i.id);
              const all = ids.every((id) => selected.has(id));
              const some = ids.some((id) => selected.has(id));
              return (
                <section key={key} className="rounded-lg border">
                  <header className="flex items-center gap-3 border-b bg-muted/40 px-3 py-2">
                    <Checkbox
                      checked={all ? true : some ? "indeterminate" : false}
                      onCheckedChange={(v) => setSelected((s) => { const n = new Set(s); ids.forEach((id) => (v === true ? n.add(id) : n.delete(id))); return n; })}
                      aria-label={`Select all ${groupName}`}
                    />
                    <span className="text-sm font-semibold">{groupName}</span>
                    <span className="text-xs text-muted-foreground">{ids.filter((id) => selected.has(id)).length}/{ids.length}</span>
                  </header>
                  <ul className="divide-y">
                    {items.map((m) => (
                      <li key={m.id}>
                        <label className="flex cursor-pointer items-start gap-3 px-3 py-2 hover:bg-muted/30">
                          <Checkbox className="mt-0.5" checked={selected.has(m.id)} onCheckedChange={(v) => setSelected((s) => { const n = new Set(s); if (v === true) n.add(m.id); else n.delete(m.id); return n; })} />
                          <span className="w-16 shrink-0 font-mono text-xs text-muted-foreground">{m.code}</span>
                          <span className="min-w-0 flex-1">
                            <span className="block text-sm">{m.title}</span>
                            <span className="block text-xs text-muted-foreground">{m.folder}</span>
                          </span>
                          {m.is_critical ? <Badge variant="danger"><ShieldAlert /> Critical</Badge> : null}
                        </label>
                      </li>
                    ))}
                  </ul>
                </section>
              );
            })}
          </CardContent>
        </Card>
      ) : null}

      {step === 3 ? (
        <Card>
          <CardHeader>
            <CardTitle>Review and create</CardTitle>
            <CardDescription>The engagement is created as a draft. Client users with access see it as &quot;Request in progress&quot; until the request list is approved and released.</CardDescription>
          </CardHeader>
          <CardContent>
            <dl className="grid grid-cols-[7.5rem_1fr] gap-x-4 gap-y-2 text-sm sm:grid-cols-[10rem_1fr]">
              <dt className="text-muted-foreground">Client</dt><dd className="font-medium">{client?.name}</dd>
              <dt className="text-muted-foreground">Type</dt><dd>{type?.name}</dd>
              <dt className="text-muted-foreground">Name</dt><dd>{name || defaultName}</dd>
              <dt className="text-muted-foreground">Period</dt><dd>{start || "Not set"} to {end}</dd>
              <dt className="text-muted-foreground">Fee</dt><dd>{fmtMoney(fee ? Number(fee) : null)}</dd>
              {([["Partner", [partnerId]], ["Manager", [managerId]], ["Team lead", [leadId]], ["EQCR reviewer", [eqcrId]], ["Team members", memberIds]] as [string, string[]][]).map(([label, ids]) => (
                <div key={label} className="contents">
                  <dt className="text-muted-foreground">{label}</dt>
                  <dd>{ids.filter(Boolean).map((id) => staff.find((s) => s.id === id)?.full_name).join(", ") || "Not set"}</dd>
                </div>
              ))}
              {away.length ? <><dt className="text-muted-foreground">Leave clashes</dt><dd className="space-y-1">{away.map((x) => <LeaveWarning key={x.id} a={x.a} name={staff.find((s) => s.id === x.id)?.full_name} />)}</dd></> : null}
              <dt className="text-muted-foreground">Checklist</dt><dd>{template?.name ?? "Master checklist"}</dd>
              <dt className="text-muted-foreground">Request items</dt><dd>{selected.size} ({critical} critical / pre-engagement)</dd>
              <dt className="text-muted-foreground">Default due date</dt><dd>{dueDate || "Not set"}</dd>
              <dt className="text-muted-foreground">Planned dates</dt>
              <dd>Start {plannedStart || "not set"}, end {plannedEnd || "not set"}, documents due {docsDue || "not set"}, report due {reportDue || "not set"}</dd>
              <dt className="text-muted-foreground">Client access</dt>
              <dd>{access.size ? clientContacts.filter((c) => access.has(c.id)).map((c) => c.full_name).join(", ") : "Nobody yet"}</dd>
            </dl>
          </CardContent>
        </Card>
      ) : null}

      <div className="flex justify-between">
        <Button variant="ghost" disabled={step === 0 || busy} onClick={() => setStep((s) => s - 1)}><ChevronLeft /> Back</Button>
        {step === 0 ? <Button disabled={!client} onClick={() => setStep(1)}>Continue <ChevronRight /></Button> : null}
        {step === 1 ? <Button disabled={!typeId || !end || !leadId || datesInvalid} onClick={goToList}>Continue <ChevronRight /></Button> : null}
        {step === 2 ? <Button disabled={selected.size === 0} onClick={() => setStep(3)}>Continue <ChevronRight /></Button> : null}
        {step === 3 ? <Button disabled={busy} onClick={create}>{busy ? <Loader2 className="animate-spin" /> : <Check />} Create engagement</Button> : null}
      </div>
    </div>
  );
}
