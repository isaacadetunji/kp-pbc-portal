"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowDown, ArrowUp, Loader2, Pencil, Plus, RefreshCw, Search } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { Avatars, EmptyState, Field, MemberPicker, NativeSelect, PersonSelect } from "@/components/dashboard/fields";
import { useAvailability } from "@/components/dashboard/use-availability";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { syncClients } from "@/lib/actions/admin";
import { createClient } from "@/lib/supabase/client";
import { fmtMoney, shortName, type Industry, type ReusableTeam, type StaffPerson, type Unit } from "@/lib/planning";
import { friendlyError } from "@/lib/utils";

export interface AllocationRow {
  id: string; name: string; manual: boolean; industry: string | null; industry_id: string | null; is_pie: boolean; has_foreign_affiliate: boolean;
  affiliate_location: string | null; engagements: { id: string; type: string }[];
  allocation: {
    client_id: string; partner_id: string | null; manager_id: string | null; lead_id: string | null; member_ids: string[]; fee: number | null;
    quarter: number | null; starts_on: string | null; ends_on: string | null;
  } | null;
}

type SortKey = "name" | "industry" | "partner" | "manager" | "lead" | "fee" | "quarter" | "start";

export function AllocationTable({
  rows, year, thisYear, unit, staff, industries, teams, canPlan, canSync, canCreate, lastSync,
}: {
  rows: AllocationRow[]; year: number; thisYear: number; unit: Unit; staff: StaffPerson[]; industries: Industry[]; teams: ReusableTeam[];
  canPlan: boolean; canSync: boolean; canCreate: boolean; lastSync: string | null;
}) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [partner, setPartner] = useState("");
  const [industry, setIndustry] = useState("");
  const [state, setState] = useState("");
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "name", dir: 1 });
  const [edit, setEdit] = useState<AllocationRow | null>(null);
  const [syncing, setSyncing] = useState(false);
  const person = useMemo(() => new Map(staff.map((s) => [s.id, s])), [staff]);
  const nameOf = (id: string | null | undefined) => (id ? person.get(id)?.full_name ?? "Former staff" : "");

  const shown = useMemo(() => {
    const n = q.trim().toLowerCase();
    const val = (r: AllocationRow): string | number => {
      const a = r.allocation;
      switch (sort.key) {
        case "industry": return r.industry ?? "";
        case "partner": return nameOf(a?.partner_id);
        case "manager": return nameOf(a?.manager_id);
        case "lead": return nameOf(a?.lead_id);
        case "fee": return Number(a?.fee ?? 0);
        case "quarter": return a?.quarter ?? 0;
        case "start": return a?.starts_on ?? "";
        default: return r.name;
      }
    };
    return rows
      .filter((r) => (!n || `${r.name} ${r.industry ?? ""}`.toLowerCase().includes(n)) && (!partner || r.allocation?.partner_id === partner)
        && (!industry || r.industry_id === industry) && (!state || (state === "open") === (r.engagements.length === 0)))
      .sort((a, b) => {
        const x = val(a), y = val(b);
        /* blanks last, whichever way the column is sorted */
        if (!x !== !y) return !x ? 1 : -1;
        return (typeof x === "number" ? x - (y as number) : x.localeCompare(y as string)) * sort.dir || a.name.localeCompare(b.name);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, q, partner, industry, state, sort, person]);
  const totalFee = shown.reduce((s, r) => s + Number(r.allocation?.fee ?? 0), 0);

  async function sync() {
    setSyncing(true);
    const res = await syncClients();
    setSyncing(false);
    if (!res.ok) return toast.error(res.error);
    toast.success(`Client register synced: ${res.data.inserted} new, ${res.data.updated} updated`);
    router.refresh();
  }

  const head = (key: SortKey, label: string, right = false) => (
    <TableHead aria-sort={sort.key === key ? (sort.dir === 1 ? "ascending" : "descending") : "none"} className={right ? "text-right" : undefined}>
      <button className="inline-flex items-center gap-1 hover:text-foreground" onClick={() => setSort((s) => ({ key, dir: s.key === key ? (-s.dir as 1 | -1) : 1 }))}>
        {label}{sort.key === key ? (sort.dir === 1 ? <ArrowUp className="size-3" /> : <ArrowDown className="size-3" />) : null}
      </button>
    </TableHead>
  );

  return (
    <div className="space-y-5">
      <PageHeader
        title="Clients & allocation"
        description={<>{unit.name} unit. Clients come from the firm&apos;s client register{lastSync ? `, last synced ${lastSync}` : ""}.</>}
        actions={
          <>
            {canSync ? <Button variant="outline" onClick={sync} disabled={syncing}>{syncing ? <Loader2 className="animate-spin" /> : <RefreshCw />} Sync now</Button> : null}
            {canCreate ? <Button asChild><Link href="/engagements/new"><Plus /> Create engagement</Link></Button> : null}
          </>
        }
      />
      <div className="flex flex-wrap items-center gap-2">
        <NativeSelect className="w-auto" aria-label="Financial year" value={year} onChange={(e) => router.push(`/dashboard/clients?year=${e.target.value}`)}>
          {Array.from({ length: 7 }, (_, i) => thisYear + 1 - i).map((y) => <option key={y} value={y}>FY{y}</option>)}
        </NativeSelect>
        <NativeSelect className="w-auto" aria-label="Partner" value={partner} onChange={(e) => setPartner(e.target.value)}>
          <option value="">All partners</option>
          {[...new Set(rows.map((r) => r.allocation?.partner_id).filter(Boolean) as string[])].map((id) => <option key={id} value={id}>{nameOf(id)}</option>)}
        </NativeSelect>
        <NativeSelect className="w-auto" aria-label="Industry" value={industry} onChange={(e) => setIndustry(e.target.value)}>
          <option value="">All industries</option>
          {industries.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
        </NativeSelect>
        <NativeSelect className="w-auto" aria-label="Engagement" value={state} onChange={(e) => setState(e.target.value)}>
          <option value="">Created or not</option><option value="open">Not yet created</option><option value="created">Engagement created</option>
        </NativeSelect>
        <NativeSelect className="w-auto sm:hidden" aria-label="Sort by" value={`${sort.key}:${sort.dir}`} onChange={(e) => { const [key, dir] = e.target.value.split(":"); setSort({ key: key as typeof sort.key, dir: Number(dir) as 1 | -1 }); }}>
          <option value="name:1">Sort by client</option><option value="partner:1">Sort by partner</option><option value="industry:1">Sort by industry</option><option value="fee:-1">Highest fee first</option><option value="quarter:1">Earliest period first</option>
        </NativeSelect>
        <div className="relative ml-auto w-full sm:w-64">
          <Search className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter clients" aria-label="Filter clients" className="pl-9" />
        </div>
      </div>

      {shown.length === 0 ? <EmptyState>No clients match. Clear a filter, or add the client under Client records.</EmptyState> : (
        <Card className="overflow-hidden">
          <Table cards>
            <TableHeader>
              <TableRow>
                {head("name", "Client")}{head("industry", "Industry")}{head("partner", "Partner")}{head("manager", "Manager")}{head("lead", "Team lead")}
                {head("fee", "Fee", true)}{head("quarter", "Period")}<TableHead>PIE</TableHead><TableHead title="Foreign parent or subsidiary">Foreign</TableHead><TableHead>Team</TableHead>
                <TableHead className="sticky right-0 bg-muted"><span className="sr-only">Actions</span></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {shown.map((r) => {
                const a = r.allocation;
                return (
                  <TableRow key={r.id}>
                    <TableCell card="title" className="min-w-52">
                      <div className="font-semibold">{r.name}</div>
                      <div className="text-xs text-muted-foreground">
                        {r.engagements.length ? r.engagements.map((e, i) => (
                          <span key={e.id}>{i ? ", " : ""}<Link className="hover:text-primary hover:underline" href={`/engagements/${e.id}`}>{e.type}</Link></span>
                        )) : "Not yet created"}
                      </div>
                    </TableCell>
                    <TableCell label="Industry">{r.industry ? <Badge variant="outline">{r.industry}</Badge> : <span className="text-muted-foreground">Not set</span>}</TableCell>
                    {[a?.partner_id, a?.manager_id, a?.lead_id].map((id, i) => (
                      <TableCell key={i} label={["Partner", "Manager", "Team lead"][i]} className="whitespace-nowrap">{id ? shortName(nameOf(id)) : <span className="text-subtle-foreground">Open</span>}</TableCell>
                    ))}
                    <TableCell label="Fee" className="text-right whitespace-nowrap">{a?.fee ? fmtMoney(a.fee) : <span className="text-subtle-foreground">Not set</span>}</TableCell>
                    <TableCell label="Period">{a?.quarter ? <Badge variant="info">Q{a.quarter}</Badge> : <Badge variant="muted">Unset</Badge>}</TableCell>
                    <TableCell label="Public interest entity" className={r.is_pie ? "font-semibold" : "text-muted-foreground"}>{r.is_pie ? "Yes" : "No"}</TableCell>
                    <TableCell label="Foreign parent or subsidiary">{r.has_foreign_affiliate ? <span className="font-medium">{r.affiliate_location ?? "Yes"}</span> : <span className="text-muted-foreground">{r.affiliate_location ?? "No"}</span>}</TableCell>
                    <TableCell label="Team"><Avatars people={(a?.member_ids ?? []).map((id) => person.get(id)).filter((p): p is StaffPerson => Boolean(p))} /></TableCell>
                    <TableCell card="wide" className="sticky right-0 bg-card">
                      <div className="flex justify-end gap-1">
                        {canCreate && !r.engagements.length ? <Button asChild size="sm" variant="outline"><Link href={`/engagements/new?client=${r.id}&year=${year}`}>Create</Link></Button> : null}
                        {canPlan ? <Button size="icon-sm" variant="ghost" onClick={() => setEdit(r)} aria-label={`Allocate ${r.name}`}><Pencil /></Button> : null}
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
          <div className="flex justify-between border-t bg-muted/40 px-4 py-2.5 text-xs text-muted-foreground">
            <span>{shown.length} client{shown.length === 1 ? "" : "s"}, {shown.filter((r) => r.allocation?.partner_id).length} with a partner</span>
            <span>Fees shown: <b className="text-foreground tabular">{fmtMoney(totalFee)}</b></span>
          </div>
        </Card>
      )}
      {edit ? <AllocationSheet key={edit.id} row={edit} year={year} unit={unit} staff={staff} industries={industries} teams={teams} onClose={() => setEdit(null)} /> : null}
    </div>
  );
}

function AllocationSheet({
  row, year, unit, staff, industries, teams, onClose,
}: { row: AllocationRow; year: number; unit: Unit; staff: StaffPerson[]; industries: Industry[]; teams: ReusableTeam[]; onClose: () => void }) {
  const router = useRouter();
  const a = row.allocation;
  const [f, setF] = useState({
    partner_id: a?.partner_id ?? "", manager_id: a?.manager_id ?? "", lead_id: a?.lead_id ?? "", member_ids: a?.member_ids ?? [],
    fee: a?.fee ? String(a.fee) : "", quarter: a?.quarter ? String(a.quarter) : "", starts_on: a?.starts_on ?? "", ends_on: a?.ends_on ?? "",
    industry_id: row.industry_id ?? "", is_pie: row.is_pie, has_foreign_affiliate: row.has_foreign_affiliate, affiliate_location: row.affiliate_location ?? "",
  });
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  const [busy, setBusy] = useState(false);
  const availability = useAvailability(unit.id, f.starts_on, f.ends_on);
  const others = (...mine: string[]) => [f.partner_id, f.manager_id, f.lead_id].filter((x) => x && !mine.includes(x));

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const { error } = await createClient().rpc("save_client_allocation", {
      p_client_id: row.id, p_unit_id: unit.id, p_year: year,
      p: { ...f, member_ids: f.member_ids.filter((m) => !others().includes(m)) },
    });
    setBusy(false);
    if (error) return toast.error(friendlyError(error));
    toast.success(`${row.name} saved for FY${year}`);
    onClose();
    router.refresh();
  }
  return (
    <Sheet open onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="sm:max-w-xl">
        <SheetHeader>
          <SheetTitle className="text-lg">{row.name}</SheetTitle>
          <SheetDescription>Allocation for FY{year}, {unit.name}. It pre-fills the engagement when you create it.</SheetDescription>
        </SheetHeader>
        <form onSubmit={save} className="flex min-h-0 flex-1 flex-col">
          <div className="flex-1 space-y-5 overflow-y-auto p-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Start date" htmlFor="al-start"><Input id="al-start" type="date" value={f.starts_on} onChange={(e) => set({ starts_on: e.target.value })} /></Field>
              <Field label="End date" htmlFor="al-end" hint="Leave is checked against these dates."><Input id="al-end" type="date" min={f.starts_on || undefined} value={f.ends_on} onChange={(e) => set({ ends_on: e.target.value })} /></Field>
              <PersonSelect id="al-partner" label="Partner" people={staff} value={f.partner_id} onChange={(v) => set({ partner_id: v })} exclude={others(f.partner_id)} availability={availability} />
              <PersonSelect id="al-manager" label="Manager" people={staff} value={f.manager_id} onChange={(v) => set({ manager_id: v })} exclude={others(f.manager_id)} availability={availability} />
              <PersonSelect id="al-lead" label="Team lead" people={staff} value={f.lead_id} onChange={(v) => set({ lead_id: v })} exclude={others(f.lead_id)} availability={availability} />
              <Field label="Drop in a team" htmlFor="al-team" hint="Fills in the team lead and members.">
                <NativeSelect id="al-team" value="" onChange={(e) => { const t = teams.find((x) => x.id === e.target.value); if (t) set({ lead_id: t.lead_id, member_ids: t.member_ids.filter((m) => m !== f.partner_id && m !== f.manager_id) }); }}>
                  <option value="">{teams.length ? "Choose a team" : "No teams built yet"}</option>
                  {teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                </NativeSelect>
              </Field>
            </div>
            <MemberPicker label="Team members" people={staff} value={f.member_ids} onChange={(v) => set({ member_ids: v })} exclude={others()} availability={availability} />
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Engagement fee (₦)" htmlFor="al-fee"><Input id="al-fee" type="number" min={0} step="0.01" inputMode="decimal" value={f.fee} onChange={(e) => set({ fee: e.target.value })} /></Field>
              <Field label="Period" htmlFor="al-q" hint="Planned execution quarter">
                <NativeSelect id="al-q" value={f.quarter} onChange={(e) => set({ quarter: e.target.value })}>
                  <option value="">Unset</option>{[1, 2, 3, 4].map((n) => <option key={n} value={n}>Q{n}</option>)}
                </NativeSelect>
              </Field>
              <Field label="Industry" htmlFor="al-ind">
                <NativeSelect id="al-ind" value={f.industry_id} onChange={(e) => set({ industry_id: e.target.value })}>
                  <option value="">Not set</option>{industries.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
                </NativeSelect>
              </Field>
              <Field label="Location of parent or subsidiary" htmlFor="al-loc"><Input id="al-loc" value={f.affiliate_location} onChange={(e) => set({ affiliate_location: e.target.value })} placeholder="For example Mauritius" maxLength={80} /></Field>
            </div>
            <div className="flex flex-wrap gap-6 text-sm">
              <label className="flex items-center gap-2"><input type="checkbox" className="size-4 accent-[var(--primary)]" checked={f.is_pie} onChange={(e) => set({ is_pie: e.target.checked })} /> Public interest entity</label>
              <label className="flex items-center gap-2"><input type="checkbox" className="size-4 accent-[var(--primary)]" checked={f.has_foreign_affiliate} onChange={(e) => set({ has_foreign_affiliate: e.target.checked })} /> Foreign parent or subsidiary</label>
            </div>
          </div>
          <div className="flex justify-end gap-2 border-t p-4">
            <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={busy}>{busy ? <Loader2 className="animate-spin" /> : null} Save allocation</Button>
          </div>
        </form>
      </SheetContent>
    </Sheet>
  );
}
