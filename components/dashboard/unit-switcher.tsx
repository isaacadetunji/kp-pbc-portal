"use client";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { Layers } from "lucide-react";
import { chooseUnit } from "@/lib/actions/unit";
import type { Unit } from "@/lib/planning";

export function UnitSwitcher({ units, current }: { units: Unit[]; current: string | null }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  if (!units.length) return null;
  const cls = "flex h-9 items-center gap-2 rounded-md border border-primary/25 bg-accent px-3 text-sm font-semibold text-accent-foreground";
  if (units.length === 1) return <span className={cls}><Layers className="size-4" aria-hidden />{units[0]!.name}</span>;
  return (
    <label className={cls}>
      <Layers className="size-4" aria-hidden /><span className="sr-only">Unit</span>
      <select className="bg-transparent outline-none" value={current ?? ""} disabled={busy}
        onChange={(e) => { const v = e.target.value; start(async () => { await chooseUnit(v); router.refresh(); }); }}>
        {units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
      </select>
    </label>
  );
}
